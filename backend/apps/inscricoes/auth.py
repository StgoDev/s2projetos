"""Autenticação assinada para o Portal do Candidato (compatível com cookie HttpOnly via BFF)."""

from __future__ import annotations

from django.core import signing
from ninja.security import HttpBearer

from apps.inscricoes.models import CandidatoProfile

SESSION_SALT = "s2projetos.candidato.session.v1"
SESSION_MAX_AGE_SECONDS = 8 * 60 * 60  # 8 horas


def issue_candidate_session_token(candidato: CandidatoProfile) -> str:
    payload = {
        "cid": str(candidato.pk),
        "uid": candidato.user_id,
    }
    return signing.dumps(payload, salt=SESSION_SALT)


def resolve_candidate_from_token(token: str) -> CandidatoProfile | None:
    if not token:
        return None
    try:
        data = signing.loads(token, salt=SESSION_SALT, max_age=SESSION_MAX_AGE_SECONDS)
    except signing.BadSignature:
        return None

    cid = data.get("cid")
    uid = data.get("uid")
    if not cid or not uid:
        return None

    return (
        CandidatoProfile.objects.select_related("user")
        .filter(
            pk=cid,
            user_id=uid,
            user__is_active=True,
            archived_at__isnull=True,
            anonymized_at__isnull=True,
        )
        .first()
    )


class CandidatoBearerAuth(HttpBearer):
    def authenticate(self, request, token: str) -> CandidatoProfile | None:
        return resolve_candidate_from_token(token)
