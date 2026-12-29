"""API Administrativa de Auditoria Append-Only, Paginação e Cruzamento de Perfis RBAC/Candidatos."""

from __future__ import annotations

import uuid

from django.core.files.storage import default_storage
from django.db import transaction
from django.http import HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.core_audit.models import AuditLogEntry
from apps.core_audit.services import (
    AuditLogQueryService,
    EnrichedAuditRecord,
    ResolvedAuditTargetContext,
    ResolvedAuditUserProfile,
)
from apps.inscricoes.models import CandidatoProfile

router = Router(tags=["Gestão Interna — Trilha de Auditoria HMAC"], auth=staff_auth)


class AuditUserProfileOut(Schema):
    actor_id: str
    profile_kind: str
    profile_kind_label: str
    is_registered_user: bool
    registered_user_id: str
    display_name: str
    secondary_identifier: str
    email: str
    cpf_mascarado: str
    active_account: bool
    cadastro_verificado: bool | None = None
    verificado_em_brt: str = ""
    verificacao_candidato_id: str = ""
    possui_foto_verificacao: bool = False
    foto_verificacao_sha256: str = ""
    possui_documento_verificacao: bool = False
    doc_identidade_tipo: str = ""
    doc_identidade_tipo_label: str = ""
    doc_identidade_content_type: str = ""
    doc_identidade_sha256: str = ""
    registered_roles: list[str]
    registered_roles_labels: list[str]
    registered_at_brt: str = ""
    last_login_brt: str = ""
    anonymized_lgpd: bool = False
    total_audit_events: int = 0


class AuditTargetContextOut(Schema):
    entity_type: str
    entity_label: str
    entity_id: str
    summary: str
    linked_candidato_actor_id: str = ""
    linked_candidato_id: str = ""
    linked_candidato_nome: str = ""
    linked_candidato_cpf_mascarado: str = ""
    linked_candidato_verificado: bool | None = None
    linked_candidato_verificado_em_brt: str = ""
    linked_candidato_possui_foto: bool = False
    linked_candidato_foto_sha256: str = ""
    linked_candidato_possui_documento: bool = False
    linked_candidato_doc_tipo_label: str = ""
    linked_candidato_doc_sha256: str = ""
    linked_protocolo: str = ""
    linked_certame_codigo: str = ""


class AuditEntryOut(Schema):
    id: int
    occurred_at: str
    occurred_at_brt: str
    data_brt: str
    hora_brt: str
    data_hora_brt: str
    actor_id: str
    actor_role: str
    actor_role_label: str
    action: str
    action_label: str
    entity_type: str
    entity_id: str
    correlation_id: str
    before_hash: str
    after_hash: str
    prev_hash: str
    entry_hash: str
    diff_payload: dict
    actor_profile: AuditUserProfileOut
    target_context: AuditTargetContextOut


class AuditPaginatedSummaryOut(Schema):
    total_geral: int
    total_filtrado: int
    atores_candidatos_distintos: int
    atores_operadores_distintos: int


class AuditPaginatedOut(Schema):
    items: list[AuditEntryOut]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_previous: bool
    has_next: bool
    resumo: AuditPaginatedSummaryOut
    perfil_individualizado: AuditUserProfileOut | None = None


class ChainVerificationOut(Schema):
    chain_intact: bool
    verified_entries: int
    head_hash: str
    broken_at_id: int | None


def _serialize_profile(profile: ResolvedAuditUserProfile) -> AuditUserProfileOut:
    return AuditUserProfileOut(
        actor_id=profile.actor_id,
        profile_kind=profile.profile_kind,
        profile_kind_label=profile.profile_kind_label,
        is_registered_user=profile.is_registered_user,
        registered_user_id=profile.registered_user_id,
        display_name=profile.display_name,
        secondary_identifier=profile.secondary_identifier,
        email=profile.email,
        cpf_mascarado=profile.cpf_mascarado,
        active_account=profile.active_account,
        cadastro_verificado=profile.cadastro_verificado,
        verificado_em_brt=profile.verificado_em_brt,
        verificacao_candidato_id=profile.verificacao_candidato_id,
        possui_foto_verificacao=profile.possui_foto_verificacao,
        foto_verificacao_sha256=profile.foto_verificacao_sha256,
        possui_documento_verificacao=profile.possui_documento_verificacao,
        doc_identidade_tipo=profile.doc_identidade_tipo,
        doc_identidade_tipo_label=profile.doc_identidade_tipo_label,
        doc_identidade_content_type=profile.doc_identidade_content_type,
        doc_identidade_sha256=profile.doc_identidade_sha256,
        registered_roles=profile.registered_roles,
        registered_roles_labels=profile.registered_roles_labels,
        registered_at_brt=profile.registered_at_brt,
        last_login_brt=profile.last_login_brt,
        anonymized_lgpd=profile.anonymized_lgpd,
        total_audit_events=profile.total_audit_events,
    )


def _serialize_target(ctx: ResolvedAuditTargetContext) -> AuditTargetContextOut:
    return AuditTargetContextOut(
        entity_type=ctx.entity_type,
        entity_label=ctx.entity_label,
        entity_id=ctx.entity_id,
        summary=ctx.summary,
        linked_candidato_actor_id=ctx.linked_candidato_actor_id,
        linked_candidato_id=ctx.linked_candidato_id,
        linked_candidato_nome=ctx.linked_candidato_nome,
        linked_candidato_cpf_mascarado=ctx.linked_candidato_cpf_mascarado,
        linked_candidato_verificado=ctx.linked_candidato_verificado,
        linked_candidato_verificado_em_brt=ctx.linked_candidato_verificado_em_brt,
        linked_candidato_possui_foto=ctx.linked_candidato_possui_foto,
        linked_candidato_foto_sha256=str(ctx.linked_candidato_foto_sha256 or ""),
        linked_candidato_possui_documento=ctx.linked_candidato_possui_documento,
        linked_candidato_doc_tipo_label=ctx.linked_candidato_doc_tipo_label,
        linked_candidato_doc_sha256=ctx.linked_candidato_doc_sha256,
        linked_protocolo=ctx.linked_protocolo,
        linked_certame_codigo=ctx.linked_certame_codigo,
    )


def _serialize_enriched_record(rec: EnrichedAuditRecord) -> AuditEntryOut:
    e = rec.entry
    return AuditEntryOut(
        id=e.id,
        occurred_at=rec.occurred_at_iso,
        occurred_at_brt=rec.occurred_at_brt_iso,
        data_brt=rec.data_brt,
        hora_brt=rec.hora_brt,
        data_hora_brt=rec.data_hora_brt,
        actor_id=e.actor_id,
        actor_role=e.actor_role,
        actor_role_label=rec.actor_role_label,
        action=e.action,
        action_label=rec.action_label,
        entity_type=e.entity_type,
        entity_id=e.entity_id,
        correlation_id=e.correlation_id,
        before_hash=e.before_hash,
        after_hash=e.after_hash,
        prev_hash=e.prev_hash,
        entry_hash=e.entry_hash,
        diff_payload=e.diff_payload,
        actor_profile=_serialize_profile(rec.actor_profile),
        target_context=_serialize_target(rec.target_context),
    )


@router.get("/", response=list[AuditEntryOut])
def listar_ultimos_eventos_auditoria(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
        SystemRole.HOMOLOGADOR,
    )
    entries = list(AuditLogEntry.objects.order_by("-id")[:50])
    service = AuditLogQueryService()
    return [_serialize_enriched_record(rec) for rec in service.enrich_entries(entries)]


@router.get("/registros", response=AuditPaginatedOut)
def consultar_registros_auditoria_paginados(
    request: HttpRequest,
    page: int = 1,
    page_size: int = 15,
    q: str = "",
    perfil_tipo: str = "",
    actor_id: str = "",
    data_inicio: str = "",
    data_fim: str = "",
):
    """Consulta paginada da trilha append-only com cruzamento de perfis e filtro temporal BRT."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
        SystemRole.HOMOLOGADOR,
    )

    service = AuditLogQueryService()
    try:
        result = service.query_paginated(
            page=page,
            page_size=page_size,
            q=q,
            perfil_tipo=perfil_tipo,
            actor_id=actor_id,
            data_inicio=data_inicio,
            data_fim=data_fim,
        )
    except ValueError as exc:
        raise HttpError(
            400,
            "Parâmetro de data inválido. Informe datas no formato AAAA-MM-DD.",
        ) from exc

    return AuditPaginatedOut(
        items=[_serialize_enriched_record(rec) for rec in result.items],
        page=result.page,
        page_size=result.page_size,
        total_items=result.total_items,
        total_pages=result.total_pages,
        has_previous=result.has_previous,
        has_next=result.has_next,
        resumo=AuditPaginatedSummaryOut(
            total_geral=result.total_geral,
            total_filtrado=result.total_items,
            atores_candidatos_distintos=result.atores_candidatos_distintos,
            atores_operadores_distintos=result.atores_operadores_distintos,
        ),
        perfil_individualizado=(
            _serialize_profile(result.perfil_individualizado)
            if result.perfil_individualizado is not None
            else None
        ),
    )


@router.get("/verificar-integridade", response=ChainVerificationOut)
def verificar_integridade_cadeia_hmac(request: HttpRequest):
    """Recalcula toda a cadeia HMAC-SHA256 do primeiro ao último registro contra adulteração."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
        SystemRole.HOMOLOGADOR,
    )

    expected_prev = "GENESIS"
    count = 0
    head_hash = "GENESIS"

    for entry in AuditLogEntry.objects.order_by("id").iterator():
        count += 1
        recomputed = AuditLogEntry.compute_hash(
            prev_hash=entry.prev_hash,
            occurred_iso=entry.occurred_at.isoformat(),
            actor_id=entry.actor_id,
            actor_role=entry.actor_role,
            action=entry.action,
            entity_type=entry.entity_type,
            entity_id=entry.entity_id,
            before_hash=entry.before_hash,
            after_hash=entry.after_hash,
            diff_payload=entry.diff_payload,
        )
        if entry.prev_hash != expected_prev or entry.entry_hash != recomputed:
            return ChainVerificationOut(
                chain_intact=False,
                verified_entries=count - 1,
                head_hash=head_hash,
                broken_at_id=entry.id,
            )
        expected_prev = entry.entry_hash
        head_hash = entry.entry_hash

    return ChainVerificationOut(
        chain_intact=True,
        verified_entries=count,
        head_hash=head_hash,
        broken_at_id=None,
    )


def _carregar_candidato_verificacao(candidato_id: str) -> CandidatoProfile:
    try:
        parsed_uuid = uuid.UUID(str(candidato_id).strip())
    except (ValueError, TypeError, AttributeError) as exc:
        raise HttpError(400, "Identificador de perfil inválido.") from exc

    candidato = get_object_or_404(
        CandidatoProfile,
        pk=parsed_uuid,
        archived_at__isnull=True,
    )
    if candidato.anonymized_at is not None:
        raise HttpError(410, "Perfil anonimizado por expiração de retenção legal (LGPD).")
    return candidato


@router.get("/candidatos/{candidato_id}/verificacao/foto")
def obter_foto_verificacao_candidato_auditoria(
    request: HttpRequest,
    candidato_id: str,
    registrar_auditoria: bool = False,
):
    """Stream privado (`s2-docs-private`) da foto cadastrada para conferência de auditoria RBAC."""
    principal: StaffPrincipal = request.auth
    actor_role = require_staff_roles(
        principal,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
        SystemRole.HOMOLOGADOR,
        SystemRole.RH_ORGAO,
    )
    candidato = _carregar_candidato_verificacao(candidato_id)
    if not candidato.possui_foto:
        raise HttpError(404, "Usuário não possui foto de identificação cadastrada.")

    try:
        with default_storage.open(candidato.foto_storage_key, "rb") as fp:
            img_bytes = fp.read()
    except OSError as exc:
        raise HttpError(404, "Foto não localizada no armazenamento privado.") from exc

    if registrar_auditoria:
        AuditLogEntry.objects.create(
            actor_id=principal.actor_id,
            actor_role=actor_role,
            action="DOCUMENT_ACCESSED",
            entity_type="CandidatoProfile",
            entity_id=str(candidato.pk),
            after_hash=candidato.foto_sha256,
            diff_payload={
                "categoria": "FOTO_VERIFICACAO_CADASTRAL",
                "origem_consulta": "AUDITORIA_CRUZAMENTO_PERFIL",
            },
        )

    mime = candidato.foto_content_type or "image/jpeg"
    ext = "png" if mime == "image/png" else "jpg"
    resp = HttpResponse(img_bytes, content_type=mime)
    resp["Content-Disposition"] = (
        f'inline; filename="foto-verificacao-{candidato.foto_sha256[:12]}.{ext}"'
    )
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@router.get("/candidatos/{candidato_id}/verificacao/documento")
@transaction.atomic
def visualizar_documento_verificacao_candidato_auditoria(
    request: HttpRequest,
    candidato_id: str,
):
    """Stream privado e auditado (`DOCUMENT_ACCESSED`) do documento oficial com foto do usuário."""
    principal: StaffPrincipal = request.auth
    actor_role = require_staff_roles(
        principal,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
        SystemRole.HOMOLOGADOR,
        SystemRole.RH_ORGAO,
    )
    candidato = _carregar_candidato_verificacao(candidato_id)
    if not candidato.possui_documento_foto:
        raise HttpError(404, "Usuário não possui documento oficial com foto cadastrado.")

    try:
        with default_storage.open(candidato.doc_identidade_storage_key, "rb") as fp:
            doc_bytes = fp.read()
    except OSError as exc:
        raise HttpError(404, "Documento não localizado no armazenamento privado.") from exc

    AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=actor_role,
        action="DOCUMENT_ACCESSED",
        entity_type="CandidatoProfile",
        entity_id=str(candidato.pk),
        after_hash=candidato.doc_identidade_sha256,
        diff_payload={
            "categoria": "DOC_IDENTIDADE_VERIFICACAO",
            "tipo_documento": candidato.doc_identidade_tipo,
            "origem_consulta": "AUDITORIA_CRUZAMENTO_PERFIL",
        },
    )

    mime = candidato.doc_identidade_content_type or "application/pdf"
    ext = "pdf" if mime == "application/pdf" else ("png" if mime == "image/png" else "jpg")
    resp = HttpResponse(doc_bytes, content_type=mime)
    resp["Content-Disposition"] = (
        f'inline; filename="documento-verificacao-{candidato.doc_identidade_sha256[:12]}.{ext}"'
    )
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp
