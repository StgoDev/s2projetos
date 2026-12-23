"""Autenticação administrativa RBAC assinada (isolada da sessão de candidatos)."""

from __future__ import annotations

from dataclasses import dataclass

from django.contrib.auth import get_user_model
from django.core import signing
from ninja.errors import HttpError
from ninja.security import HttpBearer

from apps.accounts.models import RoleAssignment, SystemRole

STAFF_SESSION_SALT = "s2projetos.staff.session.v1"
STAFF_SESSION_MAX_AGE_SECONDS = 8 * 60 * 60  # 8 horas
User = get_user_model()


@dataclass
class StaffPrincipal:
    user_id: int
    username: str
    email: str
    actor_id: str
    roles: list[str]

    def has_any_role(self, *allowed: str) -> bool:
        return bool(set(self.roles) & set(allowed))

    def primary_role_for(self, *allowed: str) -> str:
        for role in allowed:
            if role in self.roles:
                return role
        return self.roles[0] if self.roles else "STAFF"


def get_active_staff_roles(user_id: int) -> list[str]:
    roles = list(
        RoleAssignment.objects.filter(
            user_id=user_id,
            active=True,
            archived_at__isnull=True,
        )
        .exclude(role=SystemRole.CANDIDATO)
        .values_list("role", flat=True)
        .distinct()
    )
    return sorted(roles)


def issue_staff_session_token(*, user_id: int, username: str) -> str:
    return signing.dumps(
        {"uid": user_id, "uname": username},
        salt=STAFF_SESSION_SALT,
    )


def resolve_staff_from_token(token: str) -> StaffPrincipal | None:
    if not token:
        return None
    try:
        payload = signing.loads(
            token,
            salt=STAFF_SESSION_SALT,
            max_age=STAFF_SESSION_MAX_AGE_SECONDS,
        )
    except signing.BadSignature:
        return None

    uid = payload.get("uid")
    if not uid:
        return None

    user = User.objects.filter(pk=uid, is_active=True).first()
    if user is None:
        return None

    roles = get_active_staff_roles(user.pk)
    if not roles:
        return None

    return StaffPrincipal(
        user_id=user.pk,
        username=user.username,
        email=user.email or "",
        actor_id=f"staff:{user.username}",
        roles=roles,
    )


class StaffBearerAuth(HttpBearer):
    def authenticate(self, request, token: str) -> StaffPrincipal | None:
        return resolve_staff_from_token(token)


staff_auth = StaffBearerAuth()


def require_staff_roles(principal: StaffPrincipal, *allowed_roles: str) -> str:
    """Valida se o operador possui ao menos um dos papéis RBAC exigidos pelo ato."""
    if not principal.has_any_role(*allowed_roles):
        exigidos = ", ".join(allowed_roles)
        raise HttpError(
            403,
            f"Acesso negado (RBAC): este ato exige um dos perfis [{exigidos}].",
        )
    return principal.primary_role_for(*allowed_roles)
