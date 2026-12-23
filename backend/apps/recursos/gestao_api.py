"""API Administrativa de Recursos (Relatoria Cega por `codigo_anonimo_recurso`)."""

from django.core.exceptions import PermissionDenied, ValidationError
from django.http import HttpRequest
from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.recursos.models import RecursoAdministrativo

router = Router(tags=["Gestão Interna — Recursos Administrativos"], auth=staff_auth)


class RecursoRelatoriaCegaOut(Schema):
    id: str
    codigo_anonimo_recurso: str
    fase: str
    questao_referencia: str
    fundamentacao: str
    status: str
    parecer_tecnico: str
    protocolado_em: str


class JulgarRecursoIn(Schema):
    decisao: str
    parecer_tecnico: str


@router.get("/", response=list[RecursoRelatoriaCegaOut])
def listar_recursos_para_relatoria(request: HttpRequest):
    """Lista recursos sem expor nome, CPF ou protocolo nominal ao relator."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.AVALIADOR,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    qs = RecursoAdministrativo.objects.filter(archived_at__isnull=True).order_by(
        "status",
        "protocolado_em",
    )
    return [
        RecursoRelatoriaCegaOut(
            id=str(r.pk),
            codigo_anonimo_recurso=r.codigo_anonimo_recurso,
            fase=r.fase,
            questao_referencia=r.questao_referencia,
            fundamentacao=r.fundamentacao,
            status=r.status,
            parecer_tecnico=r.parecer_tecnico,
            protocolado_em=r.protocolado_em.isoformat(),
        )
        for r in qs
    ]


@router.post("/{recurso_id}/julgar")
def julgar_recurso_administrativo(
    request: HttpRequest,
    recurso_id: str,
    payload: JulgarRecursoIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.HOMOLOGADOR, SystemRole.AVALIADOR)
    rec = get_object_or_404(RecursoAdministrativo, pk=recurso_id, archived_at__isnull=True)
    try:
        rec.julgar_recurso(
            decisao=payload.decisao.strip(),
            parecer_tecnico=payload.parecer_tecnico.strip(),
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    except ValidationError as exc:
        raise HttpError(422, str(exc)) from exc

    return {"ok": True, "status": rec.status}
