"""API de Autenticação Administrativa e Visão Executiva RBAC (/api/v1/gestao/auth/)."""

from django.contrib.auth import get_user_model
from django.http import HttpRequest
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.accounts.auth import (
    StaffPrincipal,
    get_active_staff_roles,
    issue_staff_session_token,
    staff_auth,
)
from apps.avaliacao.models import ClassificationSnapshot
from apps.convocacao.models import LoteConvocacao
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import Certame
from apps.inscricoes.models import Inscricao, SolicitacaoIsencao, StatusAnalise
from apps.recursos.models import RecursoAdministrativo, StatusRecurso

router = Router(tags=["Gestão Interna — Autenticação & RBAC"])
User = get_user_model()


class StaffLoginIn(Schema):
    identificador: str
    senha: str


class StaffOperatorOut(Schema):
    actor_id: str
    username: str
    email: str
    roles: list[str]


class StaffLoginOut(Schema):
    token: str
    expires_in_seconds: int
    operador: StaffOperatorOut


class StaffDashboardMetricsOut(Schema):
    total_certames: int
    total_inscricoes: int
    isencoes_pendentes: int
    recursos_pendentes: int
    snapshots_gerados: int
    lotes_convocacao: int
    eventos_auditoria: int


class StaffMeOut(Schema):
    operador: StaffOperatorOut
    metricas: StaffDashboardMetricsOut


@router.post("/login", response=StaffLoginOut, auth=None)
def autenticar_operador_gestao(request: HttpRequest, payload: StaffLoginIn):
    ident = payload.identificador.strip()
    if "@" in ident:
        user = User.objects.filter(email__iexact=ident, is_active=True).first()
    else:
        user = User.objects.filter(username=ident, is_active=True).first()

    if user is None or not user.check_password(payload.senha):
        raise HttpError(401, "Credenciais administrativas inválidas.")

    roles = get_active_staff_roles(user.pk)
    if not roles:
        raise HttpError(
            403,
            "Acesso bloqueado: esta conta não possui papel administrativo ativo (RBAC).",
        )

    actor_id = f"staff:{user.username}"
    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=roles[0],
        action="STAFF_AUTHENTICATED",
        entity_type="StaffSession",
        entity_id=str(user.pk),
        diff_payload={"username": user.username, "roles": roles},
    )

    token = issue_staff_session_token(user_id=user.pk, username=user.username)
    return StaffLoginOut(
        token=token,
        expires_in_seconds=28800,
        operador=StaffOperatorOut(
            actor_id=actor_id,
            username=user.username,
            email=user.email or "",
            roles=roles,
        ),
    )


@router.get("/me", response=StaffMeOut, auth=staff_auth)
def obter_sessao_e_metricas_gestao(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    metricas = StaffDashboardMetricsOut(
        total_certames=Certame.objects.filter(archived_at__isnull=True).count(),
        total_inscricoes=Inscricao.objects.filter(archived_at__isnull=True).count(),
        isencoes_pendentes=SolicitacaoIsencao.objects.filter(
            status=StatusAnalise.PENDENTE,
            archived_at__isnull=True,
        ).count(),
        recursos_pendentes=RecursoAdministrativo.objects.filter(
            status__in=[StatusRecurso.PROTOCOLADO, StatusRecurso.EM_ANALISE],
            archived_at__isnull=True,
        ).count(),
        snapshots_gerados=ClassificationSnapshot.objects.filter(archived_at__isnull=True).count(),
        lotes_convocacao=LoteConvocacao.objects.filter(archived_at__isnull=True).count(),
        eventos_auditoria=AuditLogEntry.objects.count(),
    )
    return StaffMeOut(
        operador=StaffOperatorOut(
            actor_id=principal.actor_id,
            username=principal.username,
            email=principal.email,
            roles=principal.roles,
        ),
        metricas=metricas,
    )
