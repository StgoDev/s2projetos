"""API Administrativa de Auditoria Append-Only e Verificação Criptográfica HMAC-SHA256."""

from django.http import HttpRequest
from ninja import Router, Schema

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.core_audit.models import AuditLogEntry

router = Router(tags=["Gestão Interna — Trilha de Auditoria HMAC"], auth=staff_auth)


class AuditEntryOut(Schema):
    id: int
    occurred_at: str
    actor_id: str
    actor_role: str
    action: str
    entity_type: str
    entity_id: str
    prev_hash: str
    entry_hash: str
    diff_payload: dict


class ChainVerificationOut(Schema):
    chain_intact: bool
    verified_entries: int
    head_hash: str
    broken_at_id: int | None


@router.get("/", response=list[AuditEntryOut])
def listar_ultimos_eventos_auditoria(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
        SystemRole.HOMOLOGADOR,
    )
    entries = AuditLogEntry.objects.order_by("-id")[:50]
    return [
        AuditEntryOut(
            id=e.id,
            occurred_at=e.occurred_at.isoformat(),
            actor_id=e.actor_id,
            actor_role=e.actor_role,
            action=e.action,
            entity_type=e.entity_type,
            entity_id=e.entity_id,
            prev_hash=e.prev_hash,
            entry_hash=e.entry_hash,
            diff_payload=e.diff_payload,
        )
        for e in entries
    ]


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
