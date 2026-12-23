"""Módulo 5 (`avaliacao`): Gabaritos, Correção às Cegas, Bancas de Cotas e Snapshots."""

from __future__ import annotations

import uuid
from decimal import Decimal

from django.core.exceptions import PermissionDenied
from django.db import models, transaction
from django.db.models import Q
from django.utils import timezone

from apps.accounts.models import assert_segregation_of_duties
from apps.core_audit.models import AuditLogEntry, SoftArchiveAuditModel
from apps.editais.models import Cargo
from apps.inscricoes.models import Inscricao, StatusAnalise


class GabaritoOficial(SoftArchiveAuditModel):
    """Versão imutável de gabarito oficial por cargo (suporta anulação universal e retificação)."""

    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="gabaritos")
    versao = models.PositiveIntegerField(default=1)
    # Formato: {"1": {"alternativa": "A", "disciplina": "ESPECIFICA", "pontos": "2.00",
    #                 "anulada": false}}
    itens = models.JSONField(default=dict)
    elaborado_por_id = models.CharField(max_length=64)
    homologado_por_id = models.CharField(max_length=64)
    publicado_em = models.DateTimeField(default=timezone.now, editable=False)

    class Meta:
        db_table = "avaliacao_gabarito_oficial"
        ordering = ["-versao"]
        constraints = [
            models.UniqueConstraint(
                fields=["cargo", "versao"],
                name="uniq_gabarito_versao_por_cargo",
            ),
        ]

    @classmethod
    @transaction.atomic
    def publicar_gabarito(
        cls,
        *,
        cargo: Cargo,
        itens: dict,
        elaborado_por_id: str,
        homologado_por_id: str,
    ) -> GabaritoOficial:
        assert_segregation_of_duties(
            creator_id=elaborado_por_id,
            approver_id=homologado_por_id,
            action_label="PUBLICACAO_GABARITO",
        )
        next_ver = (
            cls.objects.filter(cargo=cargo)
            .order_by("-versao")
            .values_list("versao", flat=True)
            .first()
            or 0
        ) + 1
        gab = cls.objects.create(
            cargo=cargo,
            versao=next_ver,
            itens=itens,
            elaborado_por_id=elaborado_por_id,
            homologado_por_id=homologado_por_id,
        )
        AuditLogEntry.objects.create(
            actor_id=homologado_por_id,
            actor_role="HOMOLOGADOR",
            action="GABARITO_PUBLISHED",
            entity_type="GabaritoOficial",
            entity_id=str(gab.pk),
            diff_payload={"cargo_codigo": cargo.codigo, "versao": next_ver},
        )
        return gab

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionDenied("Gabarito publicado é imutável; publique nova versão.")
        super().save(*args, **kwargs)


class FolhaRespostaObjetiva(SoftArchiveAuditModel):
    inscricao = models.OneToOneField(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="folha_objetiva",
    )
    presente = models.BooleanField(default=True)
    respostas_marcadas = models.JSONField(default=dict, blank=True)
    leitura_sha256 = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "avaliacao_folha_resposta_objetiva"


class BlindEnvelopeMap(SoftArchiveAuditModel):
    """Custódia segregada do código anônimo de correção às cegas (inacessível ao avaliador)."""

    inscricao = models.OneToOneField(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="envelope_cego",
    )
    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="envelopes_cegos")
    codigo_anonimo = models.CharField(max_length=64, unique=True, db_index=True)
    aberto = models.BooleanField(default=False, db_index=True)
    gerado_por_id = models.CharField(max_length=64)
    aberto_por_id = models.CharField(max_length=64, blank=True, default="")
    aberto_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "avaliacao_blind_envelope_map"

    @classmethod
    @transaction.atomic
    def gerar_envelope(cls, *, inscricao: Inscricao, gerado_por_id: str) -> BlindEnvelopeMap:
        token = f"BLIND-{uuid.uuid4().hex.upper()}"
        return cls.objects.create(
            inscricao=inscricao,
            cargo=inscricao.cargo,
            codigo_anonimo=token,
            gerado_por_id=gerado_por_id,
        )


class AvaliacaoCegaItem(SoftArchiveAuditModel):
    """Nota lançada pelo avaliador operando exclusivamente sobre `codigo_anonimo` (sem PII)."""

    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="avaliacoes_cegas")
    codigo_anonimo = models.CharField(max_length=64, unique=True, db_index=True)
    nota_discursiva = models.DecimalField(
        max_digits=10,
        decimal_places=4,
        default=Decimal("0.0000"),
    )
    nota_titulos = models.DecimalField(
        max_digits=10,
        decimal_places=4,
        default=Decimal("0.0000"),
    )
    espelho_quesitos = models.JSONField(default=dict, blank=True)
    avaliador_id = models.CharField(max_length=64)

    class Meta:
        db_table = "avaliacao_cega_item"
        constraints = [
            models.CheckConstraint(
                condition=Q(nota_discursiva__gte=Decimal("0.0000"))
                & Q(nota_titulos__gte=Decimal("0.0000")),
                name="chk_notas_cegas_nao_negativas",
            ),
        ]


@transaction.atomic
def abrir_envelopes_cegos_cargo(
    *,
    cargo: Cargo,
    coordenador_id: str,
) -> int:
    """Abre formalmente os envelopes cegos de um cargo após 100% das notas estarem lançadas."""
    envelopes = list(
        BlindEnvelopeMap.objects.select_for_update().filter(cargo=cargo, aberto=False)
    )
    if not envelopes:
        return 0

    codigos = [e.codigo_anonimo for e in envelopes]
    lancados = set(
        AvaliacaoCegaItem.objects.filter(cargo=cargo, codigo_anonimo__in=codigos).values_list(
            "codigo_anonimo",
            flat=True,
        )
    )
    faltantes = set(codigos) - lancados
    if faltantes:
        raise PermissionDenied(
            f"Abertura bloqueada: restam {len(faltantes)} provas cegas sem nota lançada."
        )

    for env in envelopes:
        assert_segregation_of_duties(
            creator_id=env.gerado_por_id,
            approver_id=coordenador_id,
            action_label="BLIND_ENVELOPE_OPENED",
        )

    now = timezone.now()
    for env in envelopes:
        env.aberto = True
        env.aberto_por_id = coordenador_id
        env.aberto_em = now
        env.save(update_fields=["aberto", "aberto_por_id", "aberto_em", "updated_at"])

    AuditLogEntry.objects.create(
        actor_id=coordenador_id,
        actor_role="HOMOLOGADOR",
        action="BLIND_ENVELOPE_OPENED",
        entity_type="Cargo",
        entity_id=str(cargo.pk),
        diff_payload={"cargo_codigo": cargo.codigo, "envelopes_abertos": len(envelopes)},
    )
    return len(envelopes)


class TipoComissaoEspecial(models.TextChoices):
    HETEROIDENTIFICACAO = "HETEROIDENTIFICACAO", "Comissão de Heteroidentificação"
    BIOPSICOSSOCIAL_PCD = "BIOPSICOSSOCIAL_PCD", "Comissão Biopsicossocial (PcD)"


class ParecerComissaoEspecial(SoftArchiveAuditModel):
    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="pareceres_comissao",
    )
    tipo_comissao = models.CharField(max_length=32, choices=TipoComissaoEspecial.choices)
    status = models.CharField(
        max_length=20,
        choices=StatusAnalise.choices,
        default=StatusAnalise.PENDENTE,
    )
    parecer_fundamentado = models.TextField()
    eliminado_por_fraude = models.BooleanField(default=False)
    avaliado_por_id = models.CharField(max_length=64)

    class Meta:
        db_table = "avaliacao_parecer_comissao_especial"

    @classmethod
    @transaction.atomic
    def registrar_parecer(
        cls,
        *,
        inscricao: Inscricao,
        tipo_comissao: str,
        deferido: bool,
        parecer_fundamentado: str,
        avaliado_por_id: str,
        eliminado_por_fraude: bool = False,
    ) -> ParecerComissaoEspecial:
        locked_insc = Inscricao.objects.select_for_update().get(pk=inscricao.pk)
        status_val = StatusAnalise.DEFERIDO if deferido else StatusAnalise.INDEFERIDO
        parecer = cls.objects.create(
            inscricao=locked_insc,
            tipo_comissao=tipo_comissao,
            status=status_val,
            parecer_fundamentado=parecer_fundamentado,
            eliminado_por_fraude=eliminado_por_fraude,
            avaliado_por_id=avaliado_por_id,
        )
        if tipo_comissao == TipoComissaoEspecial.BIOPSICOSSOCIAL_PCD:
            locked_insc.pcd_deferido = deferido
        elif tipo_comissao == TipoComissaoEspecial.HETEROIDENTIFICACAO:
            locked_insc.cota_racial_deferida = deferido

        if eliminado_por_fraude:
            from apps.inscricoes.models import InscricaoStatus

            locked_insc.status = InscricaoStatus.INDEFERIDA

        locked_insc.save(
            update_fields=["pcd_deferido", "cota_racial_deferida", "status", "updated_at"]
        )
        AuditLogEntry.objects.create(
            actor_id=avaliado_por_id,
            actor_role="COMISSAO_COTAS",
            action="QUOTA_COMMISSION_DECIDED",
            entity_type="ParecerComissaoEspecial",
            entity_id=str(parecer.pk),
            diff_payload={
                "inscricao_id": str(locked_insc.pk),
                "tipo_comissao": tipo_comissao,
                "status": status_val,
                "eliminado_por_fraude": eliminado_por_fraude,
            },
        )
        return parecer


class TipoSnapshotClassificacao(models.TextChoices):
    RESULTADO_PRELIMINAR = "RESULTADO_PRELIMINAR", "Resultado Preliminar"
    RESULTADO_POS_RECURSO = "RESULTADO_POS_RECURSO", "Resultado Pós-Recurso"
    HOMOLOGADO_DEFINITIVO = "HOMOLOGADO_DEFINITIVO", "Resultado Final Homologado"


class ClassificationSnapshot(SoftArchiveAuditModel):
    """Snapshot imutável e reprodutível de classificação com assinatura SHA-256 canônica."""

    cargo = models.ForeignKey(
        Cargo,
        on_delete=models.PROTECT,
        related_name="snapshots_classificacao",
    )
    gabarito = models.ForeignKey(
        GabaritoOficial,
        on_delete=models.PROTECT,
        related_name="snapshots_classificacao",
    )
    edital_versao = models.PositiveIntegerField()
    tipo = models.CharField(max_length=32, choices=TipoSnapshotClassificacao.choices, db_index=True)
    algorithm_version = models.CharField(max_length=32, default="s2-scoring-v1.0")
    data_corte_idade = models.DateField()
    parametros_aplicados = models.JSONField(default=dict)
    snapshot_sha256 = models.CharField(max_length=64, db_index=True)
    gerado_por_id = models.CharField(max_length=64)

    class Meta:
        db_table = "avaliacao_classification_snapshot"
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionDenied("ClassificationSnapshot é imutável após geração.")
        super().save(*args, **kwargs)


class ClassificationSnapshotRow(SoftArchiveAuditModel):
    snapshot = models.ForeignKey(
        ClassificationSnapshot,
        on_delete=models.PROTECT,
        related_name="linhas",
    )
    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="linhas_classificacao",
    )
    cpf_mascarado = models.CharField(max_length=16)
    candidato_nome = models.CharField(max_length=200)
    idoso_prioridade_legal = models.BooleanField(default=False)
    idade_dias = models.PositiveIntegerField()
    nota_especifica = models.DecimalField(max_digits=10, decimal_places=4)
    nota_portugues = models.DecimalField(max_digits=10, decimal_places=4)
    nota_gerais = models.DecimalField(max_digits=10, decimal_places=4)
    nota_objetiva = models.DecimalField(max_digits=10, decimal_places=4)
    nota_discursiva = models.DecimalField(max_digits=10, decimal_places=4)
    nota_titulos = models.DecimalField(max_digits=10, decimal_places=4)
    nota_final = models.DecimalField(max_digits=10, decimal_places=4)
    posicao_ac = models.PositiveIntegerField()
    posicao_pcd = models.PositiveIntegerField(null=True, blank=True)
    posicao_ppp = models.PositiveIntegerField(null=True, blank=True)
    ocupa_vaga_imediata_ac = models.BooleanField(default=False)
    consome_vaga_cota_pcd = models.BooleanField(default=False)
    consome_vaga_cota_ppp = models.BooleanField(default=False)
    tiebreak_trace = models.CharField(max_length=64, default="NOTA_FINAL")

    class Meta:
        db_table = "avaliacao_classification_snapshot_row"
        ordering = ["posicao_ac"]
        constraints = [
            models.UniqueConstraint(
                fields=["snapshot", "inscricao"],
                name="uniq_inscricao_por_snapshot",
            ),
            models.UniqueConstraint(
                fields=["snapshot", "posicao_ac"],
                name="uniq_posicao_ac_por_snapshot",
            ),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionDenied("Linha de snapshot de classificação é imutável.")
        super().save(*args, **kwargs)
