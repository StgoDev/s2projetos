"""API Administrativa de Inscrições, Isenções, Atendimento Especial, Comprovantes e Financeiro."""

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
    CategoriaDocumento,
    DocumentoCandidato,
    Inscricao,
    InscricaoStatus,
    SolicitacaoIsencao,
    StatusAnalise,
)
from apps.inscricoes.tasks import emitir_cci_inscricao_task

router = Router(tags=["Gestão Interna — Inscrições & Financeiro"], auth=staff_auth)


class InscricaoAdminRowOut(Schema):
    id: str
    protocolo: str
    certame_codigo: str
    cargo_codigo: str
    candidato_nome: str
    cpf_mascarado: str
    modalidade: str
    status: str
    comprovante_pendente: bool = False
    cci_emitido: bool


class ComprovantePagamentoPendenteOut(Schema):
    inscricao_id: str
    documento_id: str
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
    protocolo: str
    candidato_nome: str
    cpf_mascarado: str
    hipotese_legal: str
    status: str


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
    comprovantes_pendentes: list[ComprovantePagamentoPendenteOut]
    isencoes: list[IsencaoPendenteOut]
    atendimentos: list[AtendimentoPendenteOut]
    arrecadacao: list[ResumoFinanceiroCertameOut]


class DecisaoAnaliseIn(Schema):
    deferido: bool
    parecer: str


class DecisaoComprovantePagamentoIn(Schema):
    aprovar: bool
    observacao: str = ""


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

    inscricoes_list = list(
        Inscricao.objects.select_related("certame", "cargo", "candidato")
        .prefetch_related("cobrancas", "documentos")
        .filter(archived_at__isnull=True)
        .order_by("-created_at")[:100]
    )

    comprovantes_pendentes: list[ComprovantePagamentoPendenteOut] = []
    inscricoes_out: list[InscricaoAdminRowOut] = []

    for i in inscricoes_list:
        comp_doc = next(
            (
                d
                for d in sorted(
                    i.documentos.all(),
                    key=lambda item: item.created_at,
                    reverse=True,
                )
                if d.archived_at is None
                and d.categoria == CategoriaDocumento.COMPROVANTE_PAGAMENTO
            ),
            None,
        )
        tem_comp_pendente = (
            i.status == InscricaoStatus.AGUARDANDO_PAGAMENTO and comp_doc is not None
        )

        if tem_comp_pendente and comp_doc is not None:
            cob = next(
                (
                    c
                    for c in sorted(
                        i.cobrancas.all(),
                        key=lambda item: item.created_at,
                        reverse=True,
                    )
                    if c.archived_at is None
                ),
                None,
            )
            comprovantes_pendentes.append(
                ComprovantePagamentoPendenteOut(
                    inscricao_id=str(i.pk),
                    documento_id=str(comp_doc.pk),
                    protocolo=i.protocolo,
                    certame_codigo=i.certame.codigo,
                    cargo_codigo=i.cargo.codigo,
                    candidato_nome=i.candidato.nome_exibicao,
                    cpf_mascarado=i.candidato.cpf_mascarado,
                    nosso_numero=cob.nosso_numero if cob else "—",
                    metodo_pagamento=cob.metodo if cob else "BOLETO",
                    valor_nominal=str(cob.valor_nominal if cob else i.cargo.taxa_inscricao),
                    content_type=comp_doc.content_type,
                    tamanho_bytes=comp_doc.tamanho_bytes,
                    arquivo_sha256=comp_doc.arquivo_sha256,
                    enviado_em=comp_doc.created_at.isoformat(),
                )
            )

        inscricoes_out.append(
            InscricaoAdminRowOut(
                id=str(i.pk),
                protocolo=i.protocolo,
                certame_codigo=i.certame.codigo,
                cargo_codigo=i.cargo.codigo,
                candidato_nome=i.candidato.nome_exibicao,
                cpf_mascarado=i.candidato.cpf_mascarado,
                modalidade=i.modalidade_solicitada,
                status=i.status,
                comprovante_pendente=tem_comp_pendente,
                cci_emitido=bool(i.cci_sha256),
            )
        )

    isencoes = (
        SolicitacaoIsencao.objects.select_related("inscricao", "inscricao__candidato")
        .filter(archived_at__isnull=True)
        .order_by("status", "-created_at")
    )
    atendimentos = (
        AtendimentoEspecializado.objects.select_related("inscricao", "inscricao__candidato")
        .filter(archived_at__isnull=True)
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
        inscricoes=inscricoes_out,
        comprovantes_pendentes=comprovantes_pendentes,
        isencoes=[
            IsencaoPendenteOut(
                id=str(iso.pk),
                protocolo=iso.inscricao.protocolo,
                candidato_nome=iso.inscricao.candidato.nome_exibicao,
                cpf_mascarado=iso.inscricao.candidato.cpf_mascarado,
                hipotese_legal=iso.hipotese_legal,
                status=iso.status,
            )
            for iso in isencoes
        ],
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
