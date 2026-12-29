"""API Administrativa de Convocação RH, Alternância de Cotas e Exportação Privada."""

from datetime import timedelta

from django.core.exceptions import PermissionDenied, ValidationError
from django.http import HttpRequest
from django.shortcuts import get_object_or_404
from django.utils import timezone
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.avaliacao.models import ClassificationSnapshot, TipoSnapshotClassificacao
from apps.convocacao.models import (
    ItemConvocacao,
    LoteConvocacao,
    abrir_lote_convocacao,
    exportar_dossie_rh_privado,
    registrar_evento_convocado,
)

router = Router(tags=["Gestão Interna — Convocação & Exportação RH"], auth=staff_auth)


class SnapshotElegivelOut(Schema):
    id: str
    cargo_id: str
    cargo_codigo: str
    snapshot_sha256: str
    total_classificados: int


class ItemConvocacaoGestaoOut(Schema):
    id: str
    numero_vaga_global: int
    origem_vaga_legal: str
    lista_efetiva_utilizada: str
    candidato_nome: str
    cpf_mascarado: str
    status: str
    ordem_fim_de_fila: int | None


class LoteConvocacaoGestaoOut(Schema):
    id: str
    numero_edital_convocacao: str
    cargo_codigo: str
    quantidade_vagas: int
    export_rh_sha256: str
    itens: list[ItemConvocacaoGestaoOut]


class PanoramaConvocacaoGestaoOut(Schema):
    snapshots_homologados: list[SnapshotElegivelOut]
    lotes: list[LoteConvocacaoGestaoOut]


class AbrirLoteIn(Schema):
    snapshot_id: str
    numero_edital_convocacao: str
    quantidade_vagas: int
    prazo_dias: int = 15


class EventoConvocadoIn(Schema):
    novo_status: str
    convocar_substituto: bool = True


@router.get("/", response=PanoramaConvocacaoGestaoOut)
def listar_panorama_convocacao(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.RH_ORGAO,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    snaps = (
        ClassificationSnapshot.objects.select_related("cargo")
        .filter(
            tipo=TipoSnapshotClassificacao.HOMOLOGADO_DEFINITIVO,
            archived_at__isnull=True,
        )
        .order_by("-created_at")
    )
    lotes = (
        LoteConvocacao.objects.select_related("cargo")
        .prefetch_related("itens__inscricao__candidato")
        .filter(archived_at__isnull=True)
        .order_by("-created_at")
    )
    return PanoramaConvocacaoGestaoOut(
        snapshots_homologados=[
            SnapshotElegivelOut(
                id=str(s.pk),
                cargo_id=str(s.cargo_id),
                cargo_codigo=s.cargo.codigo,
                snapshot_sha256=s.snapshot_sha256,
                total_classificados=s.linhas.count(),
            )
            for s in snaps
        ],
        lotes=[
            LoteConvocacaoGestaoOut(
                id=str(lt.pk),
                numero_edital_convocacao=lt.numero_edital_convocacao,
                cargo_codigo=lt.cargo.codigo,
                quantidade_vagas=lt.quantidade_vagas,
                export_rh_sha256=lt.export_rh_sha256,
                itens=[
                    ItemConvocacaoGestaoOut(
                        id=str(i.pk),
                        numero_vaga_global=i.numero_vaga_global,
                        origem_vaga_legal=i.origem_vaga_legal,
                        lista_efetiva_utilizada=i.lista_efetiva_utilizada,
                        candidato_nome=i.inscricao.candidato.nome_exibicao,
                        cpf_mascarado=i.inscricao.candidato.cpf_mascarado,
                        status=i.status,
                        ordem_fim_de_fila=i.ordem_fim_de_fila,
                    )
                    for i in lt.itens.all()
                ],
            )
            for lt in lotes
        ],
    )


@router.post("/lotes")
def criar_lote_de_convocacao(request: HttpRequest, payload: AbrirLoteIn):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.RH_ORGAO)
    snap = get_object_or_404(
        ClassificationSnapshot.objects.select_related("cargo"),
        pk=payload.snapshot_id,
        archived_at__isnull=True,
    )
    prazo = timezone.now() + timedelta(days=max(1, payload.prazo_dias))
    try:
        lote = abrir_lote_convocacao(
            cargo=snap.cargo,
            snapshot=snap,
            numero_edital_convocacao=payload.numero_edital_convocacao.strip(),
            quantidade_vagas=payload.quantidade_vagas,
            prazo_apresentacao_em=prazo,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except (PermissionDenied, ValidationError) as exc:
        raise HttpError(422, str(exc)) from exc
    return {"ok": True, "lote_id": str(lote.pk), "itens": lote.itens.count()}


@router.post("/itens/{item_id}/evento")
def registrar_situacao_convocado(
    request: HttpRequest,
    item_id: str,
    payload: EventoConvocadoIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.RH_ORGAO)
    item = get_object_or_404(ItemConvocacao, pk=item_id, archived_at__isnull=True)
    try:
        sub = registrar_evento_convocado(
            item=item,
            novo_status=payload.novo_status,
            actor_id=principal.actor_id,
            actor_role=role,
            convocar_substituto=payload.convocar_substituto,
            novo_prazo_substituto=timezone.now() + timedelta(days=15),
        )
    except ValidationError as exc:
        raise HttpError(422, str(exc)) from exc
    return {
        "ok": True,
        "substituto_convocado": sub.inscricao.candidato.nome_exibicao if sub else None,
    }


@router.post("/lotes/{lote_id}/exportar-rh")
def exportar_pacote_rh(request: HttpRequest, lote_id: str):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.RH_ORGAO)
    lote = get_object_or_404(LoteConvocacao, pk=lote_id, archived_at__isnull=True)
    resultado = exportar_dossie_rh_privado(
        lote=lote,
        actor_id=principal.actor_id,
        actor_role=role,
        persist_to_storage=True,
    )
    return resultado
