"""API Administrativa de Inscrições, Isenções, Atendimento Especial, Comprovantes e Financeiro."""

from __future__ import annotations

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.http import HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import Certame
from apps.financeiro.models import (
    consolidar_arrecadacao_certame,
    decidir_comprovante_pagamento_manual,
)
from apps.inscricoes.models import (
    AtendimentoEspecializado,
    DocumentoCandidato,
    Inscricao,
    InscricaoStatus,
    SolicitacaoIsencao,
    StatusAnalise,
)
from apps.inscricoes.services import (
    InscricaoListItemDTO,
    InscricaoQueryService,
    IsencaoTriageItemDTO,
    IsencaoTriageService,
    PaginatedInscricoesDTO,
    PaginatedIsencoesDTO,
)
from apps.inscricoes.tasks import emitir_cci_inscricao_task

router = Router(tags=["Gestão Interna — Inscrições & Financeiro"], auth=staff_auth)


class InscricaoAdminRowOut(Schema):
    id: str
    numero_ordem: int = 1
    protocolo: str
    created_at: str = ""
    data_brt: str = ""
    hora_brt: str = ""
    data_hora_brt: str = ""
    certame_codigo: str
    certame_titulo: str = ""
    cargo_codigo: str
    cargo_nome: str = ""
    candidato_nome: str
    cpf_mascarado: str
    candidato_email: str = ""
    modalidade: str
    status: str
    comprovante_pendente: bool = False
    possui_pagamento_confirmado: bool = False
    permite_excluir: bool = True
    motivo_bloqueio_exclusao: str = ""
    cci_emitido: bool


class InscricaoSummaryOut(Schema):
    total_ativas: int
    total_filtrado: int
    confirmadas: int
    aguardando_pagamento: int
    isencao_em_analise: int


class CertameFilterOptionOut(Schema):
    codigo: str
    titulo: str


class InscricoesPaginadasOut(Schema):
    items: list[InscricaoAdminRowOut]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_previous: bool
    has_next: bool
    resumo: InscricaoSummaryOut
    certames_disponiveis: list[CertameFilterOptionOut]


class ComprovantePagamentoPendenteOut(Schema):
    inscricao_id: str
    documento_id: str = ""
    protocolo: str
    certame_codigo: str
    cargo_codigo: str
    candidato_nome: str
    cpf_mascarado: str
    nosso_numero: str
    metodo_pagamento: str
    valor_nominal: str
    content_type: str
    tamanho_bytes: int
    arquivo_sha256: str
    enviado_em: str


class IsencaoPendenteOut(Schema):
    id: str
    numero_ordem: int = 1
    inscricao_id: str = ""
    protocolo: str
    certame_codigo: str = ""
    cargo_codigo: str = ""
    candidato_nome: str
    cpf_mascarado: str
    hipotese_legal: str
    status: str
    solicitado_data_brt: str = ""
    solicitado_hora_brt: str = ""
    solicitado_data_hora_brt: str = ""
    comprovante_doc_id: str = ""
    comprovante_formato: str = ""
    parecer: str = ""
    analisado_por_id: str = ""
    analisado_em_brt: str = ""


class IsencaoCountersOut(Schema):
    pendentes: int
    deferidas: int
    indeferidas: int
    todas: int


class IsencoesPaginadasOut(Schema):
    items: list[IsencaoPendenteOut]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_previous: bool
    has_next: bool
    status_filtro_aplicado: str
    contadores: IsencaoCountersOut


class AtendimentoPendenteOut(Schema):
    id: str
    protocolo: str
    candidato_nome: str
    tipo_recurso: str
    status: str


class ResumoFinanceiroCertameOut(Schema):
    certame_codigo: str
    certame_titulo: str
    total_cobrancas: int
    cobrancas_pagas: int
    total_arrecadado: str


class PanoramaInscricoesFinanceiroOut(Schema):
    inscricoes: list[InscricaoAdminRowOut]
    inscricoes_pagina: InscricoesPaginadasOut
    comprovantes_pendentes: list[ComprovantePagamentoPendenteOut]
    isencoes: list[IsencaoPendenteOut]
    isencoes_pagina: IsencoesPaginadasOut
    atendimentos: list[AtendimentoPendenteOut]
    arrecadacao: list[ResumoFinanceiroCertameOut]


class DecisaoAnaliseIn(Schema):
    deferido: bool
    parecer: str


class DecisaoIsencaoLoteIn(Schema):
    isencao_ids: list[str]
    deferido: bool
    parecer: str


class ExcluirInscricaoIn(Schema):
    motivo: str


class DecisaoComprovantePagamentoIn(Schema):
    aprovar: bool
    observacao: str = ""


def _serialize_inscricao_item(dto: InscricaoListItemDTO) -> InscricaoAdminRowOut:
    return InscricaoAdminRowOut(
        id=dto.id,
        numero_ordem=dto.numero_ordem,
        protocolo=dto.protocolo,
        created_at=dto.created_at_iso,
        data_brt=dto.data_brt,
        hora_brt=dto.hora_brt,
        data_hora_brt=dto.data_hora_brt,
        certame_codigo=dto.certame_codigo,
        certame_titulo=dto.certame_titulo,
        cargo_codigo=dto.cargo_codigo,
        cargo_nome=dto.cargo_nome,
        candidato_nome=dto.candidato_nome,
        cpf_mascarado=dto.cpf_mascarado,
        candidato_email=dto.candidato_email,
        modalidade=dto.modalidade,
        status=dto.status,
        comprovante_pendente=dto.comprovante_pendente,
        possui_pagamento_confirmado=dto.possui_pagamento_confirmado,
        permite_excluir=dto.permite_excluir,
        motivo_bloqueio_exclusao=dto.motivo_bloqueio_exclusao,
        cci_emitido=dto.cci_emitido,
    )


def _serialize_inscricoes_page(res: PaginatedInscricoesDTO) -> InscricoesPaginadasOut:
    return InscricoesPaginadasOut(
        items=[_serialize_inscricao_item(it) for it in res.items],
        page=res.page,
        page_size=res.page_size,
        total_items=res.total_items,
        total_pages=res.total_pages,
        has_previous=res.has_previous,
        has_next=res.has_next,
        resumo=InscricaoSummaryOut(
            total_ativas=res.resumo.total_ativas,
            total_filtrado=res.resumo.total_filtrado,
            confirmadas=res.resumo.confirmadas,
            aguardando_pagamento=res.resumo.aguardando_pagamento,
            isencao_em_analise=res.resumo.isencao_em_analise,
        ),
        certames_disponiveis=[
            CertameFilterOptionOut(codigo=cod, titulo=tit)
            for cod, tit in res.certames_disponiveis
        ],
    )


def _serialize_isencao_item(dto: IsencaoTriageItemDTO) -> IsencaoPendenteOut:
    return IsencaoPendenteOut(
        id=dto.id,
        numero_ordem=dto.numero_ordem,
        inscricao_id=dto.inscricao_id,
        protocolo=dto.protocolo,
        certame_codigo=dto.certame_codigo,
        cargo_codigo=dto.cargo_codigo,
        candidato_nome=dto.candidato_nome,
        cpf_mascarado=dto.cpf_mascarado,
        hipotese_legal=dto.hipotese_legal,
        status=dto.status,
        solicitado_data_brt=dto.solicitado_data_brt,
        solicitado_hora_brt=dto.solicitado_hora_brt,
        solicitado_data_hora_brt=dto.solicitado_data_hora_brt,
        comprovante_doc_id=dto.comprovante_doc_id,
        comprovante_formato=dto.comprovante_formato,
        parecer=dto.parecer,
        analisado_por_id=dto.analisado_por_id,
        analisado_em_brt=dto.analisado_em_brt,
    )


def _serialize_isencoes_page(res: PaginatedIsencoesDTO) -> IsencoesPaginadasOut:
    return IsencoesPaginadasOut(
        items=[_serialize_isencao_item(it) for it in res.items],
        page=res.page,
        page_size=res.page_size,
        total_items=res.total_items,
        total_pages=res.total_pages,
        has_previous=res.has_previous,
        has_next=res.has_next,
        status_filtro_aplicado=res.status_filtro_aplicado,
        contadores=IsencaoCountersOut(
            pendentes=res.contadores.pendentes,
            deferidas=res.contadores.deferidas,
            indeferidas=res.contadores.indeferidas,
            todas=res.contadores.todas,
        ),
    )


@router.get("/", response=PanoramaInscricoesFinanceiroOut)
def listar_inscricoes_e_financeiro(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.FINANCEIRO,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )

    insc_service = InscricaoQueryService()
    isencao_service = IsencaoTriageService()

    insc_page_dto = insc_service.query_paginated(page=1, page_size=25)
    isencao_page_dto = isencao_service.query_paginated(page=1, page_size=25, status=None)
    insc_page_out = _serialize_inscricoes_page(insc_page_dto)
    isencao_page_out = _serialize_isencoes_page(isencao_page_dto)

    comprovantes_pendentes = [
        ComprovantePagamentoPendenteOut(**row)
        for row in insc_service.list_pending_payment_receipts()
    ]

    atendimentos = (
        AtendimentoEspecializado.objects.select_related("inscricao", "inscricao__candidato")
        .filter(archived_at__isnull=True, inscricao__archived_at__isnull=True)
        .order_by("status", "-created_at")
    )
    certames = Certame.objects.filter(archived_at__isnull=True).order_by("-created_at")
    arrecadacao: list[ResumoFinanceiroCertameOut] = []
    for cert in certames:
        dados = consolidar_arrecadacao_certame(cert.pk)
        arrecadacao.append(
            ResumoFinanceiroCertameOut(
                certame_codigo=cert.codigo,
                certame_titulo=cert.titulo,
                total_cobrancas=int(dados["total_cobrancas"]),
                cobrancas_pagas=int(dados["cobrancas_pagas"]),
                total_arrecadado=str(dados["total_arrecadado"]),
            )
        )

    return PanoramaInscricoesFinanceiroOut(
        inscricoes=insc_page_out.items,
        inscricoes_pagina=insc_page_out,
        comprovantes_pendentes=comprovantes_pendentes,
        isencoes=isencao_page_out.items,
        isencoes_pagina=isencao_page_out,
        atendimentos=[
            AtendimentoPendenteOut(
                id=str(at.pk),
                protocolo=at.inscricao.protocolo,
                candidato_nome=at.inscricao.candidato.nome_exibicao,
                tipo_recurso=at.tipo_recurso,
                status=at.status,
            )
            for at in atendimentos
        ],
        arrecadacao=arrecadacao,
    )


@router.get("/registros", response=InscricoesPaginadasOut)
def consultar_inscricoes_paginadas(
    request: HttpRequest,
    page: int = 1,
    page_size: int = 25,
    q: str = "",
    certame_codigo: str = "",
    status: str = "",
    modalidade: str = "",
    data_inicio: str = "",
    data_fim: str = "",
    ordenacao: str = "recentes",
):
    """Consulta paginada de alta demanda das inscrições com Nº de Ordem e Data/Hora BRT."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.FINANCEIRO,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    service = InscricaoQueryService()
    try:
        dto = service.query_paginated(
            page=page,
            page_size=page_size,
            q=q,
            certame_codigo=certame_codigo,
            status=status,
            modalidade=modalidade,
            data_inicio=data_inicio,
            data_fim=data_fim,
            ordenacao=ordenacao,
        )
    except ValueError as exc:
        raise HttpError(400, "Data inválida. Utilize o formato AAAA-MM-DD.") from exc
    return _serialize_inscricoes_page(dto)


@router.post("/{inscricao_id}/excluir")
def excluir_inscricao_administrativamente(
    request: HttpRequest,
    inscricao_id: str,
    payload: ExcluirInscricaoIn,
):
    """Arquiva administrativamente a inscrição mediante motivo auditado sem afetar o candidato."""
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
    )
    insc = get_object_or_404(Inscricao, pk=inscricao_id, archived_at__isnull=True)
    try:
        insc.excluir_administrativamente(
            motivo=payload.motivo,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return {
        "ok": True,
        "id": str(insc.pk),
        "protocolo": insc.protocolo,
        "status": insc.status,
    }


@router.get("/isencoes", response=IsencoesPaginadasOut)
def consultar_isencoes_paginadas(
    request: HttpRequest,
    page: int = 1,
    page_size: int = 25,
    status: str = "TODAS",
    q: str = "",
    certame_codigo: str = "",
    ordenacao: str = "fila_fifo",
):
    """Consulta paginada de solicitações de isenção com contadores por status e anexo privado."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.FINANCEIRO,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    service = IsencaoTriageService()
    dto = service.query_paginated(
        page=page,
        page_size=page_size,
        status=status,
        q=q,
        certame_codigo=certame_codigo,
        ordenacao=ordenacao,
    )
    return _serialize_isencoes_page(dto)


@router.post("/isencoes/decidir-lote")
def decidir_solicitacoes_isencao_em_lote(
    request: HttpRequest,
    payload: DecisaoIsencaoLoteIn,
):
    """Julga em lote solicitações de isenção pendentes com auditoria individual e global."""
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL, SystemRole.HOMOLOGADOR)
    try:
        resultado = IsencaoTriageService.decidir_em_lote(
            isencao_ids=payload.isencao_ids,
            deferido=payload.deferido,
            parecer=payload.parecer,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return {"ok": True, **resultado}


@router.get("/documentos/{doc_id}/visualizar")
def visualizar_comprovante_ou_documento_financeiro(request: HttpRequest, doc_id: str):
    """Stream privado e auditado do comprovante/documento para conferência administrativa."""
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(
        principal,
        SystemRole.FINANCEIRO,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    doc = get_object_or_404(
        DocumentoCandidato.objects.select_related("inscricao"),
        pk=doc_id,
        archived_at__isnull=True,
    )
    try:
        raw_bytes = doc.ler_bytes_auditado(
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    except OSError as exc:
        raise HttpError(404, "Arquivo não localizado no armazenamento privado.") from exc

    mime = doc.content_type or "application/pdf"
    ext = "pdf" if mime == "application/pdf" else ("png" if mime == "image/png" else "jpg")
    resp = HttpResponse(raw_bytes, content_type=mime)
    resp["Content-Disposition"] = (
        f'inline; filename="{doc.inscricao.protocolo}-{doc.categoria.lower()}.{ext}"'
    )
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@router.post("/{inscricao_id}/decidir-pagamento")
def decidir_pagamento_por_comprovante(
    request: HttpRequest,
    inscricao_id: str,
    payload: DecisaoComprovantePagamentoIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(
        principal,
        SystemRole.FINANCEIRO,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
    )
    try:
        resultado = decidir_comprovante_pagamento_manual(
            inscricao_id=inscricao_id,
            aprovar=payload.aprovar,
            observacao=payload.observacao,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except Inscricao.DoesNotExist as exc:
        raise HttpError(404, "Inscrição não localizada.") from exc
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return {"ok": True, **resultado}


@router.post("/isencoes/{isencao_id}/decidir")
def decidir_solicitacao_isencao(
    request: HttpRequest,
    isencao_id: str,
    payload: DecisaoAnaliseIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL, SystemRole.HOMOLOGADOR)
    if len(payload.parecer.strip()) < 8:
        raise HttpError(422, "Informe fundamentação mínima de 8 caracteres para a decisão.")

    iso = get_object_or_404(SolicitacaoIsencao, pk=isencao_id, archived_at__isnull=True)
    iso.decidir(
        deferido=payload.deferido,
        parecer=payload.parecer.strip(),
        actor_id=principal.actor_id,
        actor_role=role,
    )
    return {"ok": True, "status": iso.status}


@router.post("/atendimentos/{atendimento_id}/decidir")
@transaction.atomic
def decidir_atendimento_especial(
    request: HttpRequest,
    atendimento_id: str,
    payload: DecisaoAnaliseIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.PERICIA_PCD,
        SystemRole.HOMOLOGADOR,
    )
    if len(payload.parecer.strip()) < 8:
        raise HttpError(422, "Informe fundamentação mínima para o atendimento especializado.")

    at = get_object_or_404(
        AtendimentoEspecializado.objects.select_for_update(),
        pk=atendimento_id,
        archived_at__isnull=True,
    )
    at.status = StatusAnalise.DEFERIDO if payload.deferido else StatusAnalise.INDEFERIDO
    at.parecer = payload.parecer.strip()
    at.analisado_por_id = principal.actor_id
    at.save(update_fields=["status", "parecer", "analisado_por_id", "updated_at"])

    AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="ATENDIMENTO_ESPECIAL_DECIDED",
        entity_type="AtendimentoEspecializado",
        entity_id=str(at.pk),
        diff_payload={"status": at.status, "tipo_recurso": at.tipo_recurso},
    )
    return {"ok": True, "status": at.status}


@router.post("/emitir-cci/{certame_codigo}")
def disparar_lote_cci_certame(request: HttpRequest, certame_codigo: str):
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, SystemRole.GESTOR_EDITAL, SystemRole.HOMOLOGADOR)
    certame = get_object_or_404(Certame, codigo=certame_codigo, archived_at__isnull=True)

    alvo_ids = list(
        Inscricao.objects.filter(
            certame=certame,
            status=InscricaoStatus.CONFIRMADA,
            cci_sha256="",
            archived_at__isnull=True,
        ).values_list("id", flat=True)
    )
    for insc_id in alvo_ids:
        emitir_cci_inscricao_task.delay(str(insc_id))

    return {"ok": True, "enfileirados": len(alvo_ids)}
