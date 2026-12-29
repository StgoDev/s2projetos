"""Módulo 7 (`convocacao`): Alternância AC/Cotas, Prazos, Fim de Fila e Exportação RH Privada."""

from __future__ import annotations

import hashlib
import json

from django.core.exceptions import PermissionDenied, ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import models, transaction
from django.db.models import Max
from django.utils import timezone

from apps.accounts.models import SystemRole
from apps.avaliacao.models import (
    ClassificationSnapshot,
    ClassificationSnapshotRow,
    TipoSnapshotClassificacao,
)
from apps.core_audit.models import AuditLogEntry, SoftArchiveAuditModel
from apps.editais.models import Cargo, ModalidadeVaga
from apps.inscricoes.models import Inscricao


def padrao_origem_vaga_por_indice(numero_vaga_global: int) -> str:
    """Regra padrão de alternância proporcional (20% PPP: 3ª, 8ª, 13ª...; PcD: 5ª, 11ª, 21ª...)."""
    if numero_vaga_global == 5 or (numero_vaga_global >= 11 and (numero_vaga_global - 1) % 10 == 0):
        return ModalidadeVaga.PCD
    if numero_vaga_global >= 3 and (numero_vaga_global - 3) % 5 == 0:
        return ModalidadeVaga.NEGROS_PPP
    return ModalidadeVaga.AMPLA_CONCORRENCIA


class LoteConvocacao(SoftArchiveAuditModel):
    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="lotes_convocacao")
    snapshot = models.ForeignKey(
        ClassificationSnapshot,
        on_delete=models.PROTECT,
        related_name="lotes_convocacao",
    )
    numero_edital_convocacao = models.CharField(max_length=48)
    quantidade_vagas = models.PositiveIntegerField()
    prazo_apresentacao_em = models.DateTimeField()
    criado_por_id = models.CharField(max_length=64)
    export_rh_key = models.CharField(max_length=255, blank=True, default="")
    export_rh_sha256 = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "convocacao_lote_convocacao"
        ordering = ["created_at"]


class StatusConvocacaoItem(models.TextChoices):
    CONVOCADO = "CONVOCADO", "Convocado (Prazo em Curso)"
    ACEITO_EM_CONFERENCIA = "ACEITO_EM_CONFERENCIA", "Aceito — Documentos em Conferência"
    APTO_POSSE = "APTO_POSSE", "Apto para Posse / Contratação"
    DESISTENTE = "DESISTENTE", "Desistente Formal"
    FIM_DE_FILA = "FIM_DE_FILA", "Reposicionado em Fim de Fila"
    ELIMINADO_PRAZO = "ELIMINADO_PRAZO", "Eliminado por Expiração de Prazo"
    SUB_JUDICE = "SUB_JUDICE", "Reserva Sub Judice"


VACANT_CONVOCATION_STATES = frozenset(
    {
        StatusConvocacaoItem.DESISTENTE,
        StatusConvocacaoItem.FIM_DE_FILA,
        StatusConvocacaoItem.ELIMINADO_PRAZO,
    }
)


class ItemConvocacao(SoftArchiveAuditModel):
    lote = models.ForeignKey(LoteConvocacao, on_delete=models.PROTECT, related_name="itens")
    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="itens_convocacao")
    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="convocacoes",
    )
    snapshot_row = models.ForeignKey(
        ClassificationSnapshotRow,
        on_delete=models.PROTECT,
        related_name="convocacoes",
    )
    numero_vaga_global = models.PositiveIntegerField()
    origem_vaga_legal = models.CharField(max_length=20, choices=ModalidadeVaga.choices)
    lista_efetiva_utilizada = models.CharField(max_length=20, choices=ModalidadeVaga.choices)
    revertida_por_esgotamento = models.BooleanField(default=False)
    prazo_limite_em = models.DateTimeField()
    status = models.CharField(
        max_length=32,
        choices=StatusConvocacaoItem.choices,
        default=StatusConvocacaoItem.CONVOCADO,
        db_index=True,
    )
    checklist_documentos = models.JSONField(default=dict, blank=True)
    ordem_fim_de_fila = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        db_table = "convocacao_item_convocacao"
        ordering = ["numero_vaga_global", "created_at"]


def _selecionar_proximo_candidato_elegivel(
    *,
    snapshot: ClassificationSnapshot,
    modalidade_alvo: str,
    ja_ativos_ids: set,
    fim_de_fila_ids: set,
) -> tuple[ClassificationSnapshotRow | None, str, bool]:
    base_qs = snapshot.linhas.select_related("inscricao", "inscricao__candidato").exclude(
        inscricao_id__in=(ja_ativos_ids | fim_de_fila_ids)
    )

    if modalidade_alvo == ModalidadeVaga.PCD:
        row = base_qs.filter(posicao_pcd__isnull=False).order_by("posicao_pcd").first()
        if row is not None:
            return row, ModalidadeVaga.PCD, False
    elif modalidade_alvo == ModalidadeVaga.NEGROS_PPP:
        row = base_qs.filter(posicao_ppp__isnull=False).order_by("posicao_ppp").first()
        if row is not None:
            return row, ModalidadeVaga.NEGROS_PPP, False

    row_ac = base_qs.order_by("posicao_ac").first()
    reverted = modalidade_alvo != ModalidadeVaga.AMPLA_CONCORRENCIA and row_ac is not None
    return row_ac, ModalidadeVaga.AMPLA_CONCORRENCIA, reverted


@transaction.atomic
def abrir_lote_convocacao(
    *,
    cargo: Cargo,
    snapshot: ClassificationSnapshot,
    numero_edital_convocacao: str,
    quantidade_vagas: int,
    prazo_apresentacao_em,
    actor_id: str,
    actor_role: str = SystemRole.RH_ORGAO,
    origens_customizadas: list[str] | None = None,
) -> LoteConvocacao:
    """Gera chamada respeitando snapshot definitivo, alternância legal e bloqueio de dupla posse."""
    if snapshot.cargo_id != cargo.pk:
        raise ValidationError("O snapshot informado não pertence ao cargo da convocação.")
    if snapshot.tipo != TipoSnapshotClassificacao.HOMOLOGADO_DEFINITIVO:
        raise PermissionDenied(
            "Convocação exige ClassificationSnapshot com status HOMOLOGADO_DEFINITIVO."
        )
    if quantidade_vagas <= 0:
        raise ValidationError("A quantidade de vagas do lote deve ser maior que zero.")

    lote = LoteConvocacao.objects.create(
        cargo=cargo,
        snapshot=snapshot,
        numero_edital_convocacao=numero_edital_convocacao,
        quantidade_vagas=quantidade_vagas,
        prazo_apresentacao_em=prazo_apresentacao_em,
        criado_por_id=actor_id,
    )

    ultimo_num = (
        ItemConvocacao.objects.filter(cargo=cargo).aggregate(m=Max("numero_vaga_global"))["m"] or 0
    )

    existentes = ItemConvocacao.objects.select_for_update().filter(cargo=cargo)
    ja_ativos_ids = {
        item.inscricao_id for item in existentes if item.status not in VACANT_CONVOCATION_STATES
    }
    fim_de_fila_ids = {
        item.inscricao_id
        for item in existentes
        if item.status == StatusConvocacaoItem.FIM_DE_FILA
        and item.inscricao_id not in ja_ativos_ids
    }

    for offset in range(1, quantidade_vagas + 1):
        vaga_num = ultimo_num + offset
        origem = (
            origens_customizadas[offset - 1]
            if origens_customizadas and offset - 1 < len(origens_customizadas)
            else padrao_origem_vaga_por_indice(vaga_num)
        )
        row, lista_usada, revertida = _selecionar_proximo_candidato_elegivel(
            snapshot=snapshot,
            modalidade_alvo=origem,
            ja_ativos_ids=ja_ativos_ids,
            fim_de_fila_ids=fim_de_fila_ids,
        )
        if row is None:
            break

        ja_ativos_ids.add(row.inscricao_id)
        item = ItemConvocacao.objects.create(
            lote=lote,
            cargo=cargo,
            inscricao=row.inscricao,
            snapshot_row=row,
            numero_vaga_global=vaga_num,
            origem_vaga_legal=origem,
            lista_efetiva_utilizada=lista_usada,
            revertida_por_esgotamento=revertida,
            prazo_limite_em=prazo_apresentacao_em,
        )
        if revertida:
            AuditLogEntry.objects.create(
                actor_id=actor_id,
                actor_role=actor_role,
                action="QUOTA_SEAT_REVERTED_TO_AC",
                entity_type="ItemConvocacao",
                entity_id=str(item.pk),
                diff_payload={
                    "numero_vaga_global": vaga_num,
                    "origem_esgotada": origem,
                    "revertida_para": lista_usada,
                },
            )

    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action="CONVOCATION_BATCH_CREATED",
        entity_type="LoteConvocacao",
        entity_id=str(lote.pk),
        diff_payload={
            "numero_edital_convocacao": numero_edital_convocacao,
            "itens_gerados": lote.itens.count(),
        },
    )
    return lote


@transaction.atomic
def registrar_evento_convocado(
    *,
    item: ItemConvocacao,
    novo_status: str,
    actor_id: str,
    actor_role: str,
    server_now_override=None,
    convocar_substituto: bool = False,
    novo_prazo_substituto=None,
) -> ItemConvocacao | None:
    """Atualiza estado de candidato convocado e opcionalmente convoca próximo da MESMA lista."""
    locked = ItemConvocacao.objects.select_for_update().select_related("lote").get(pk=item.pk)
    ref_now = server_now_override or timezone.now()

    if (
        novo_status == StatusConvocacaoItem.ACEITO_EM_CONFERENCIA
        and ref_now > locked.prazo_limite_em
    ):
        raise ValidationError("Prazo legal de apresentação expirado segundo o relógio oficial.")

    if novo_status == StatusConvocacaoItem.FIM_DE_FILA:
        max_ff = (
            ItemConvocacao.objects.filter(cargo=locked.cargo).aggregate(
                m=Max("ordem_fim_de_fila")
            )["m"]
            or 0
        )
        locked.ordem_fim_de_fila = max_ff + 1

    old_status = locked.status
    locked.status = novo_status
    locked.save(update_fields=["status", "ordem_fim_de_fila", "updated_at"])

    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action="CONVOCATION_STATUS_CHANGED",
        entity_type="ItemConvocacao",
        entity_id=str(locked.pk),
        diff_payload={
            "from_status": old_status,
            "to_status": novo_status,
            "numero_vaga_global": locked.numero_vaga_global,
            "origem_vaga_legal": locked.origem_vaga_legal,
        },
    )

    if not convocar_substituto or novo_status not in VACANT_CONVOCATION_STATES:
        return None

    # Vacância em vaga reservada busca primeiro na MESMA lista reservada (`origem_vaga_legal`)
    todos = ItemConvocacao.objects.filter(cargo=locked.cargo)
    ja_ativos_ids = {
        i.inscricao_id
        for i in todos
        if i.status not in VACANT_CONVOCATION_STATES or i.inscricao_id == locked.inscricao_id
    }
    # Exclui também quem já desistiu/expirou definitivamente
    definitivos_excluidos = {
        i.inscricao_id
        for i in todos
        if i.status in {StatusConvocacaoItem.DESISTENTE, StatusConvocacaoItem.ELIMINADO_PRAZO}
    }
    fim_de_fila_ids = {
        i.inscricao_id for i in todos if i.status == StatusConvocacaoItem.FIM_DE_FILA
    }

    row, lista_usada, revertida = _selecionar_proximo_candidato_elegivel(
        snapshot=locked.lote.snapshot,
        modalidade_alvo=locked.origem_vaga_legal,
        ja_ativos_ids=(ja_ativos_ids | definitivos_excluidos),
        fim_de_fila_ids=fim_de_fila_ids,
    )
    if row is None:
        return None

    substituto = ItemConvocacao.objects.create(
        lote=locked.lote,
        cargo=locked.cargo,
        inscricao=row.inscricao,
        snapshot_row=row,
        numero_vaga_global=locked.numero_vaga_global,
        origem_vaga_legal=locked.origem_vaga_legal,
        lista_efetiva_utilizada=lista_usada,
        revertida_por_esgotamento=revertida,
        prazo_limite_em=novo_prazo_substituto or locked.prazo_limite_em,
    )
    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action="RELEASED_TO_NEXT_CANDIDATE",
        entity_type="ItemConvocacao",
        entity_id=str(substituto.pk),
        diff_payload={
            "vacated_item_id": str(locked.pk),
            "numero_vaga_global": locked.numero_vaga_global,
            "origem_vaga_legal": locked.origem_vaga_legal,
            "lista_efetiva_utilizada": lista_usada,
        },
    )
    return substituto


@transaction.atomic
def exportar_dossie_rh_privado(
    *,
    lote: LoteConvocacao,
    actor_id: str,
    actor_role: str,
    persist_to_storage: bool = True,
) -> dict[str, str | int]:
    """Gera pacote estruturado para o RH em `s2-docs-private` (sem laudos clínicos PcD)."""
    if actor_role != SystemRole.RH_ORGAO:
        raise PermissionDenied(
            "Apenas o papel RH_ORGAO pode exportar pacotes de convocação ao RH."
        )

    itens = list(
        lote.itens.select_related("inscricao", "inscricao__candidato", "snapshot_row").order_by(
            "numero_vaga_global",
            "created_at",
        )
    )
    registros = [
        {
            "numero_vaga_global": item.numero_vaga_global,
            "origem_vaga_legal": item.origem_vaga_legal,
            "lista_efetiva_utilizada": item.lista_efetiva_utilizada,
            "protocolo_inscricao": item.inscricao.protocolo,
            "nome_candidato": item.inscricao.candidato.nome_exibicao,
            "cpf_mascarado": item.inscricao.candidato.cpf_mascarado,
            "posicao_ac": item.snapshot_row.posicao_ac,
            "status_convocacao": item.status,
        }
        for item in itens
    ]
    raw_bytes = json.dumps(
        {
            "lote_id": str(lote.pk),
            "edital_convocacao": lote.numero_edital_convocacao,
            "snapshot_sha256": lote.snapshot.snapshot_sha256,
            "registros": registros,
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    digest = hashlib.sha256(raw_bytes).hexdigest()
    key = f"exports/rh/{lote.cargo_id}/{lote.pk}-{digest[:12]}.json"

    if persist_to_storage:
        default_storage.save(key, ContentFile(raw_bytes))

    lote.export_rh_key = key
    lote.export_rh_sha256 = digest
    lote.save(update_fields=["export_rh_key", "export_rh_sha256", "updated_at"])

    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action="RH_EXPORT_GENERATED",
        entity_type="LoteConvocacao",
        entity_id=str(lote.pk),
        after_hash=digest,
        diff_payload={
            "quantidade_registros": len(registros),
            "storage_key": key,
            "sha256": digest,
        },
    )
    return {"storage_key": key, "sha256": digest, "quantidade_registros": len(registros)}
