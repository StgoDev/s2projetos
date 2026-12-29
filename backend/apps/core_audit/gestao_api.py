"""API Administrativa de Auditoria Append-Only, Paginação e Cruzamento de Perfis RBAC/Candidatos."""

from __future__ import annotations

from django.http import HttpRequest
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
    linked_candidato_nome: str = ""
    linked_candidato_cpf_mascarado: str = ""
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
        linked_candidato_nome=ctx.linked_candidato_nome,
        linked_candidato_cpf_mascarado=ctx.linked_candidato_cpf_mascarado,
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
    """Recalcula toda a cadeia HMAC-SHA256 desde GENESIS para comprovar ausência de adulteração."""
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
