"""Endpoints desidentificados de relatoria de recursos e consulta por protocolo."""

from django.shortcuts import get_object_or_404
from ninja import Router, Schema

from apps.recursos.models import RecursoAdministrativo

router = Router(tags=["Recursos Administrativos"])


class RecursoProtocoloOut(Schema):
    protocolo: str
    fase: str
    questao_referencia: str
    status: str
    parecer_tecnico: str


@router.get("/protocolo/{protocolo}", response=RecursoProtocoloOut, auth=None)
def consultar_recurso(request, protocolo: str):
    rec = get_object_or_404(RecursoAdministrativo, protocolo=protocolo)
    return RecursoProtocoloOut(
        protocolo=rec.protocolo,
        fase=rec.fase,
        questao_referencia=rec.questao_referencia,
        status=rec.status,
        parecer_tecnico=rec.parecer_tecnico,
    )
