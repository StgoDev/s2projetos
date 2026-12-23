"""API Administrativa de Avaliação: Correção às Cegas, Comissões PcD/Cotas e Snapshots."""

from datetime import date
from decimal import Decimal

from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import HttpRequest
from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.avaliacao.engine import gerar_snapshot_classificacao
from apps.avaliacao.models import (
    AvaliacaoCegaItem,
    BlindEnvelopeMap,
    ClassificationSnapshot,
    GabaritoOficial,
    ParecerComissaoEspecial,
    abrir_envelopes_cegos_cargo,
)
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import Cargo, ModalidadeVaga
from apps.inscricoes.models import DocumentoCandidato, Inscricao, InscricaoStatus

router = Router(tags=["Gestão Interna — Avaliação, Bancas & Snapshots"], auth=staff_auth)


class CargoResumoRefOut(Schema):
    id: str
    certame_codigo: str
    codigo: str
    nome: str


class ItemMaloteCegoOut(Schema):
    cargo_id: str
    cargo_codigo: str
    codigo_anonimo: str
    aberto: bool
    nota_lancada: bool
    nota_discursiva: Decimal
    nota_titulos: Decimal


class PanoramaCorrecaoCegaOut(Schema):
    cargos: list[CargoResumoRefOut]
    itens: list[ItemMaloteCegoOut]


class LancarNotaCegaIn(Schema):
    codigo_anonimo: str
    nota_discursiva: Decimal
    nota_titulos: Decimal = Decimal("0.0000")


class DocSensivelRefOut(Schema):
    id: str
    categoria: str
    arquivo_sha256: str
    tamanho_bytes: int


class CandidatoComissaoOut(Schema):
    inscricao_id: str
    protocolo: str
    cargo_codigo: str
    candidato_nome: str
    cpf_mascarado: str
    modalidade_solicitada: str
    pcd_deferido: bool
    cota_racial_deferida: bool
    documentos: list[DocSensivelRefOut]


class RegistrarParecerComissaoIn(Schema):
    inscricao_id: str
    tipo_comissao: str
    deferido: bool
    parecer_fundamentado: str
    eliminado_por_fraude: bool = False


class PublicarGabaritoIn(Schema):
    cargo_id: str
    elaborado_por_id: str
    itens: dict


class GerarSnapshotIn(Schema):
    cargo_id: str
    tipo_snapshot: str = "RESULTADO_PRELIMINAR"
    data_corte_idade: date


class SnapshotResumoGestaoOut(Schema):
    id: str
    cargo_codigo: str
    tipo: str
    edital_versao: int
    gabarito_versao: int
    snapshot_sha256: str
    total_classificados: int
    created_at: str


@router.get("/correcao-cega", response=PanoramaCorrecaoCegaOut)
def obter_lote_correcao_cega(request: HttpRequest):
    """Retorna tokens desidentificados sem nenhum JOIN com candidato ou protocolo."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.AVALIADOR,
        SystemRole.HOMOLOGADOR,
        SystemRole.GESTOR_EDITAL,
    )
    cargos = (
        Cargo.objects.select_related("certame")
        .filter(archived_at__isnull=True)
        .order_by("certame__codigo", "codigo")
    )
    envelopes = list(
        BlindEnvelopeMap.objects.select_related("cargo")
        .filter(archived_at__isnull=True)
        .order_by("aberto", "codigo_anonimo")
    )
    notas_map = {
        a.codigo_anonimo: a
        for a in AvaliacaoCegaItem.objects.filter(
            codigo_anonimo__in=[e.codigo_anonimo for e in envelopes]
        )
    }

    return PanoramaCorrecaoCegaOut(
        cargos=[
            CargoResumoRefOut(
                id=str(c.pk),
                certame_codigo=c.certame.codigo,
                codigo=c.codigo,
                nome=c.nome,
            )
            for c in cargos
        ],
        itens=[
            ItemMaloteCegoOut(
                cargo_id=str(env.cargo_id),
                cargo_codigo=env.cargo.codigo,
                codigo_anonimo=env.codigo_anonimo,
                aberto=env.aberto,
                nota_lancada=(env.codigo_anonimo in notas_map),
                nota_discursiva=(
                    notas_map[env.codigo_anonimo].nota_discursiva
                    if env.codigo_anonimo in notas_map
                    else Decimal("0.0000")
                ),
                nota_titulos=(
                    notas_map[env.codigo_anonimo].nota_titulos
                    if env.codigo_anonimo in notas_map
                    else Decimal("0.0000")
                ),
            )
            for env in envelopes
        ],
    )


@router.post("/correcao-cega/gerar-malote/{cargo_id}")
@transaction.atomic
def gerar_malote_cego_do_cargo(request: HttpRequest, cargo_id: str):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL)
    cargo = get_object_or_404(Cargo, pk=cargo_id, archived_at__isnull=True)

    confirmadas = Inscricao.objects.filter(
        cargo=cargo,
        status=InscricaoStatus.CONFIRMADA,
        envelope_cego__isnull=True,
        archived_at__isnull=True,
    )
    criados = 0
    for insc in confirmadas:
        BlindEnvelopeMap.gerar_envelope(inscricao=insc, gerado_por_id=principal.actor_id)
        criados += 1

    AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="BLIND_BATCH_GENERATED",
        entity_type="Cargo",
        entity_id=str(cargo.pk),
        diff_payload={"cargo_codigo": cargo.codigo, "novos_envelopes": criados},
    )
    return {"ok": True, "novos_envelopes": criados}


@router.post("/correcao-cega/lancar-nota")
@transaction.atomic
def lancar_nota_desidentificada(request: HttpRequest, payload: LancarNotaCegaIn):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.AVALIADOR)
    if payload.nota_discursiva < Decimal("0") or payload.nota_titulos < Decimal("0"):
        raise HttpError(422, "Notas não podem ser negativas.")

    envelope = get_object_or_404(
        BlindEnvelopeMap.objects.select_for_update(),
        codigo_anonimo=payload.codigo_anonimo.strip(),
        archived_at__isnull=True,
    )
    if envelope.aberto:
        raise HttpError(409, "Envelope cego já foi aberto; alterações diretas estão bloqueadas.")

    item, _ = AvaliacaoCegaItem.objects.update_or_create(
        codigo_anonimo=envelope.codigo_anonimo,
        defaults={
            "cargo": envelope.cargo,
            "nota_discursiva": payload.nota_discursiva,
            "nota_titulos": payload.nota_titulos,
            "avaliador_id": principal.actor_id,
        },
    )
    AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="BLIND_SCORE_RECORDED",
        entity_type="AvaliacaoCegaItem",
        entity_id=str(item.pk),
        diff_payload={
            "codigo_anonimo": envelope.codigo_anonimo,
            "nota_discursiva": str(payload.nota_discursiva),
            "nota_titulos": str(payload.nota_titulos),
        },
    )
    return {"ok": True, "codigo_anonimo": envelope.codigo_anonimo}


@router.post("/correcao-cega/abrir-envelopes/{cargo_id}")
def abrir_envelopes_homologados(request: HttpRequest, cargo_id: str):
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, SystemRole.HOMOLOGADOR)
    cargo = get_object_or_404(Cargo, pk=cargo_id, archived_at__isnull=True)
    try:
        total = abrir_envelopes_cegos_cargo(cargo=cargo, coordenador_id=principal.actor_id)
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    return {"ok": True, "envelopes_abertos": total}


@router.get("/comissoes", response=list[CandidatoComissaoOut])
def listar_fila_comissoes_cotas_pcd(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.COMISSAO_COTAS,
        SystemRole.PERICIA_PCD,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    qs = (
        Inscricao.objects.select_related("cargo", "candidato")
        .prefetch_related("documentos")
        .filter(
            archived_at__isnull=True,
        )
        .exclude(modalidade_solicitada=ModalidadeVaga.AMPLA_CONCORRENCIA)
        .order_by("-created_at")
    )
    return [
        CandidatoComissaoOut(
            inscricao_id=str(i.pk),
            protocolo=i.protocolo,
            cargo_codigo=i.cargo.codigo,
            candidato_nome=i.candidato.nome_exibicao,
            cpf_mascarado=i.candidato.cpf_mascarado,
            modalidade_solicitada=i.modalidade_solicitada,
            pcd_deferido=i.pcd_deferido,
            cota_racial_deferida=i.cota_racial_deferida,
            documentos=[
                DocSensivelRefOut(
                    id=str(d.pk),
                    categoria=d.categoria,
                    arquivo_sha256=d.arquivo_sha256,
                    tamanho_bytes=d.tamanho_bytes,
                )
                for d in i.documentos.all()
                if d.archived_at is None
            ],
        )
        for i in qs
    ]


@router.post("/comissoes/documentos/{doc_id}/url-temporaria")
def emitir_url_temporaria_laudo_sensivel(request: HttpRequest, doc_id: str):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(
        principal,
        SystemRole.PERICIA_PCD,
        SystemRole.COMISSAO_COTAS,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    doc = get_object_or_404(
        DocumentoCandidato.objects.select_related("inscricao"),
        pk=doc_id,
        archived_at__isnull=True,
    )
    try:
        signed_url = doc.gerar_url_acesso_auditado(
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    return {"url_temporaria": signed_url, "ttl_segundos": 120, "sha256": doc.arquivo_sha256}


@router.post("/comissoes/parecer")
def emitir_parecer_comissao(request: HttpRequest, payload: RegistrarParecerComissaoIn):
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, SystemRole.COMISSAO_COTAS, SystemRole.PERICIA_PCD)
    if len(payload.parecer_fundamentado.strip()) < 10:
        raise HttpError(422, "O parecer fundamentado da comissão deve ter ao menos 10 caracteres.")

    insc = get_object_or_404(Inscricao, pk=payload.inscricao_id, archived_at__isnull=True)
    parecer = ParecerComissaoEspecial.registrar_parecer(
        inscricao=insc,
        tipo_comissao=payload.tipo_comissao,
        deferido=payload.deferido,
        parecer_fundamentado=payload.parecer_fundamentado.strip(),
        avaliado_por_id=principal.actor_id,
        eliminado_por_fraude=payload.eliminado_por_fraude,
    )
    return {"ok": True, "status": parecer.status}


@router.get("/snapshots", response=list[SnapshotResumoGestaoOut])
def listar_snapshots_classificacao(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.RH_ORGAO,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    snaps = (
        ClassificationSnapshot.objects.select_related("cargo", "gabarito")
        .filter(archived_at__isnull=True)
        .order_by("-created_at")
    )
    return [
        SnapshotResumoGestaoOut(
            id=str(s.pk),
            cargo_codigo=s.cargo.codigo,
            tipo=s.tipo,
            edital_versao=s.edital_versao,
            gabarito_versao=s.gabarito.versao,
            snapshot_sha256=s.snapshot_sha256,
            total_classificados=s.linhas.count(),
            created_at=s.created_at.isoformat(),
        )
        for s in snaps
    ]


@router.post("/gabaritos")
def publicar_novo_gabarito_cargo(request: HttpRequest, payload: PublicarGabaritoIn):
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, SystemRole.HOMOLOGADOR)
    cargo = get_object_or_404(Cargo, pk=payload.cargo_id, archived_at__isnull=True)
    try:
        gab = GabaritoOficial.publicar_gabarito(
            cargo=cargo,
            itens=payload.itens,
            elaborado_por_id=payload.elaborado_por_id.strip(),
            homologado_por_id=principal.actor_id,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    return {"ok": True, "gabarito_id": str(gab.pk), "versao": gab.versao}


@router.post("/snapshots/gerar", response=SnapshotResumoGestaoOut)
def disparar_geracao_snapshot(request: HttpRequest, payload: GerarSnapshotIn):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.HOMOLOGADOR)
    cargo = get_object_or_404(
        Cargo.objects.select_related("certame"),
        pk=payload.cargo_id,
        archived_at__isnull=True,
    )
    gabarito = cargo.gabaritos.order_by("-versao").first()
    if gabarito is None:
        raise HttpError(422, "Publique um Gabarito Oficial para o cargo antes de gerar snapshot.")

    try:
        snap = gerar_snapshot_classificacao(
            cargo=cargo,
            gabarito=gabarito,
            tipo_snapshot=payload.tipo_snapshot,
            data_corte_idade=payload.data_corte_idade,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc

    return SnapshotResumoGestaoOut(
        id=str(snap.pk),
        cargo_codigo=cargo.codigo,
        tipo=snap.tipo,
        edital_versao=snap.edital_versao,
        gabarito_versao=gabarito.versao,
        snapshot_sha256=snap.snapshot_sha256,
        total_classificados=snap.linhas.count(),
        created_at=snap.created_at.isoformat(),
    )
