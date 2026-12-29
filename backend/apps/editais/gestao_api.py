"""API Administrativa de Editais PDF-First, Edição Segura, Histórico Antes/Depois e Homologação."""

import base64
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.http import HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.text import slugify
from ninja import File, Router, Schema, UploadedFile
from ninja.errors import HttpError
from ninja.responses import Status

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.core_audit.lgpd import compute_sha256_bytes, only_digits, validate_upload_magic_bytes
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    SHA256_HEX_RE,
    Cargo,
    Certame,
    CertameEdicaoHistorico,
    CertameStatus,
    EtapaCronograma,
    ModalidadeCertame,
    ModalidadeVaga,
    OrgaoContratante,
    ReservaVaga,
    Retificacao,
    TipoEventoEdicaoCertame,
)
from apps.editais.pdf_extractor import extrair_metadados_edital_pdf
from apps.editais.revision_service import (
    CargoEditSpec,
    EtapaEditSpec,
    aplicar_edicao_auditada_certame,
    build_certame_snapshot,
    get_inscritos_por_cargo,
)
from apps.editais.storage import (
    NormativeStorageUnavailableError,
    read_normative_pdf_by_sha256,
    save_normative_pdf,
    staging_pdf_key,
    versioned_pdf_key,
)

router = Router(tags=["Gestão Interna — Editais & Homologação"], auth=staff_auth)

MAX_EDITAL_PDF_BYTES = 25 * 1024 * 1024
FIXTURE_PDF_PATH = (
    Path(__file__).resolve().parent / "fixtures" / "edital_buriti_dos_lopes_002_2026.pdf"
)


class OrgaoAdminOut(Schema):
    id: str
    nome: str
    sigla: str
    cnpj: str
    uf: str
    esfera: str


class OrgaoCreateIn(Schema):
    nome: str
    sigla: str
    cnpj: str
    uf: str
    esfera: str = "MUNICIPAL"


class CargoGestaoOut(Schema):
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_ac: int
    vagas_pcd: int
    vagas_ppp: int
    vagas_imediatas: int
    cadastro_reserva: int
    possui_cadastro_reserva: bool
    inscritos_ativos: int


class EtapaGestaoOut(Schema):
    codigo_etapa: str
    titulo: str
    inicio_em: str
    fim_em: str
    aberta_agora: bool


class CertameGestaoOut(Schema):
    id: str
    codigo: str
    slug: str
    titulo: str
    orgao_id: str
    orgao_sigla: str
    orgao_nome: str
    numero_edital: str
    modalidade_certame: str
    status: str
    versao_vigente: int
    validade_meses: int
    metodos_pagamento_aceitos: list[str]
    exige_titulos_na_inscricao: bool
    contato_oficial_email: str
    edital_pdf_sha256: str
    tem_pdf_anexado: bool
    inscricao_aberta_agora: bool
    visivel_externamente: bool = True
    ocultado_motivo: str = ""
    ocultado_em: str = ""
    ocultado_por_id: str = ""
    elaborado_por_id: str
    ultimo_editor_id: str
    homologado_por_id: str
    updated_at: str
    cargos: list[CargoGestaoOut]
    cronograma: list[EtapaGestaoOut]
    total_retificacoes: int
    total_revisoes: int


class PanoramaEditaisGestaoOut(Schema):
    orgaos: list[OrgaoAdminOut]
    certames: list[CertameGestaoOut]


class CertameDetalheEdicaoOut(Schema):
    certame: CertameGestaoOut
    orgaos: list[OrgaoAdminOut]


class CargoDraftIn(Schema):
    codigo: str
    nome: str
    escolaridade: str = "Ensino Superior Completo"
    carga_horaria: str = "40h"
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_ac: int
    vagas_ppp: int = 0
    vagas_pcd: int = 0
    cadastro_reserva: int = 0
    possui_cadastro_reserva: bool = True


class EtapaDraftIn(Schema):
    codigo_etapa: str
    titulo: str
    inicio_em: datetime
    fim_em: datetime


class NovoCertameCompletoIn(Schema):
    orgao_id: str
    codigo: str
    titulo: str
    numero_edital: str
    modalidade_certame: str = ModalidadeCertame.CONCURSO_PUBLICO
    validade_meses: int = 24
    metodos_pagamento_aceitos: list[str] = ["PIX", "BOLETO"]
    exige_titulos_na_inscricao: bool = False
    contato_oficial_email: str = ""
    pdf_base64: str = ""
    edital_pdf_sha256: str = ""
    cargos: list[CargoDraftIn] = []
    etapas_cronograma: list[EtapaDraftIn] = []
    # Campos legados opcionais (compatibilidade retroativa com chamadas single-cargo)
    cargo_codigo: str = ""
    cargo_nome: str = ""
    cargo_escolaridade: str = "Ensino Superior Completo"
    carga_horaria: str = "40h"
    remuneracao_inicial: Decimal = Decimal("0.00")
    taxa_inscricao: Decimal = Decimal("0.00")
    vagas_ac: int = 0
    vagas_ppp: int = 0
    vagas_pcd: int = 0
    cadastro_reserva: int = 0
    inscricao_inicio: datetime | None = None
    inscricao_fim: datetime | None = None


class EditarCertameIn(Schema):
    orgao_id: str
    titulo: str
    numero_edital: str
    modalidade_certame: str = ModalidadeCertame.CONCURSO_PUBLICO
    validade_meses: int = 12
    metodos_pagamento_aceitos: list[str] = ["BOLETO"]
    exige_titulos_na_inscricao: bool = False
    contato_oficial_email: str = ""
    pdf_base64: str = ""
    edital_pdf_sha256: str = ""
    cargos: list[CargoDraftIn]
    etapas_cronograma: list[EtapaDraftIn]
    motivo: str = ""
    expected_updated_at: str = ""


class DiffCampoOut(Schema):
    escopo: str
    campo: str
    rotulo: str
    antes: str
    depois: str


class RevisaoHistoricoOut(Schema):
    numero_revisao: int
    tipo_evento: str
    tipo_evento_label: str
    actor_id: str
    actor_role: str
    occurred_at: str
    motivo: str
    status_no_momento: str
    versao_antes: int
    versao_depois: int
    before_pdf_sha256: str
    after_pdf_sha256: str
    diff_campos: list[DiffCampoOut]
    audit_entry_hash: str


class CertameHistoricoListOut(Schema):
    codigo: str
    slug: str
    titulo: str
    numero_edital: str
    orgao_sigla: str
    orgao_nome: str
    status: str
    versao_vigente: int
    elaborado_por_id: str
    ultimo_editor_id: str
    homologado_por_id: str
    revisoes: list[RevisaoHistoricoOut]


class OrgaoSugestaoOut(Schema):
    nome: str
    sigla: str
    cnpj: str
    uf: str
    esfera: str


class CargoSugestaoOut(Schema):
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_ac: int
    vagas_pcd: int
    vagas_ppp: int
    cadastro_reserva: int
    possui_cadastro_reserva: bool


class EtapaSugestaoOut(Schema):
    codigo_etapa: str
    titulo: str
    inicio_em: str
    fim_em: str


class AnaliseEditalPdfOut(Schema):
    pdf_sha256: str
    nome_arquivo: str
    tamanho_bytes: int
    paginas: int
    orgao_existente_id: str
    sugestao_orgao: OrgaoSugestaoOut
    codigo_sugerido: str
    numero_edital: str
    titulo_sugerido: str
    modalidade_certame: str
    validade_meses: int
    metodos_pagamento_aceitos: list[str]
    exige_titulos_na_inscricao: bool
    contato_oficial_email: str
    cota_pcd_percentual: Decimal
    cota_negros_percentual: Decimal
    sugestao_cargos: list[CargoSugestaoOut]
    sugestao_cronograma: list[EtapaSugestaoOut]
    alertas: list[str]


class TransicaoCertameIn(Schema):
    novo_status: str
    motivo: str = ""


class AlterarVisibilidadeExternaIn(Schema):
    visivel_externamente: bool
    motivo: str = ""
    homologar_se_rascunho: bool = False


class PreviewSsrCargoOut(Schema):
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_imediatas: int
    cadastro_reserva: int
    possui_cadastro_reserva: bool


class PreviewSsrEtapaOut(Schema):
    codigo_etapa: str
    titulo: str
    inicio_em: str
    fim_em: str
    aberta_agora: bool


class PreviewSsrRetificacaoOut(Schema):
    numero_sequencial: int
    resumo_publico: str
    pdf_sha256: str
    publicada_em: str


class PreviewSsrCertameOut(Schema):
    codigo: str
    slug: str
    titulo: str
    orgao_nome: str
    orgao_sigla: str
    numero_edital: str
    modalidade_certame: str
    status: str
    versao_vigente: int
    validade_meses: int
    metodos_pagamento_aceitos: list[str]
    exige_titulos_na_inscricao: bool
    contato_oficial_email: str
    edital_pdf_sha256: str
    tem_pdf_oficial: bool
    visivel_externamente: bool
    ocultado_motivo: str
    ocultado_em: str
    ocultado_por_id: str
    elaborado_por_id: str
    ultimo_editor_id: str
    homologado_por_id: str
    actor_id: str
    actor_roles: list[str]
    permite_alternar_visibilidade: bool
    permite_homologar: bool
    cargos: list[PreviewSsrCargoOut]
    cronograma: list[PreviewSsrEtapaOut]
    retificacoes: list[PreviewSsrRetificacaoOut]


class PublicarRetificacaoIn(Schema):
    resumo_publico: str
    fundamentacao: str
    elaborado_por_id: str
    pdf_sha256: str


def _resolve_pdf_bytes(sha256_hex: str, preferred_key: str = "") -> bytes | None:
    sha_clean = (sha256_hex or "").strip().lower()
    if not SHA256_HEX_RE.match(sha_clean):
        return None
    stored = read_normative_pdf_by_sha256(sha256_hex=sha_clean, preferred_key=preferred_key)
    if stored is not None:
        return stored
    if FIXTURE_PDF_PATH.exists():
        fixture_bytes = FIXTURE_PDF_PATH.read_bytes()
        if compute_sha256_bytes(fixture_bytes) == sha_clean:
            save_normative_pdf(storage_key=staging_pdf_key(sha_clean), pdf_bytes=fixture_bytes)
            return fixture_bytes
    return None


def _serialize_orgao(o: OrgaoContratante) -> OrgaoAdminOut:
    return OrgaoAdminOut(
        id=str(o.pk),
        nome=o.nome,
        sigla=o.sigla,
        cnpj=o.cnpj,
        uf=o.uf,
        esfera=o.esfera,
    )


def _serialize_certame_gestao(c: Certame) -> CertameGestaoOut:
    cargos = (
        c.cargos.filter(archived_at__isnull=True)
        .prefetch_related("reservas_vagas")
        .order_by("codigo")
    )
    inscritos_map = get_inscritos_por_cargo(c)
    etapas = c.cronograma.filter(
        archived_at__isnull=True,
        superseded_by__isnull=True,
        publicada=True,
    ).order_by("inicio_em")
    now = timezone.now()
    etapas_list = list(etapas)
    insc_aberta = any(
        et.codigo_etapa == "INSCRICAO" and et.is_open(now) for et in etapas_list
    )
    has_pdf = bool(c.edital_pdf_sha256 and len(c.edital_pdf_sha256.strip()) == 64)

    cargos_out: list[CargoGestaoOut] = []
    for cg in cargos:
        res_map = {
            rv.modalidade: rv.quantidade_vagas
            for rv in cg.reservas_vagas.filter(archived_at__isnull=True)
        }
        cargos_out.append(
            CargoGestaoOut(
                codigo=cg.codigo,
                nome=cg.nome,
                escolaridade=cg.escolaridade,
                carga_horaria=cg.carga_horaria,
                remuneracao_inicial=cg.remuneracao_inicial,
                taxa_inscricao=cg.taxa_inscricao,
                vagas_ac=res_map.get(ModalidadeVaga.AMPLA_CONCORRENCIA, cg.vagas_imediatas),
                vagas_pcd=res_map.get(ModalidadeVaga.PCD, 0),
                vagas_ppp=res_map.get(ModalidadeVaga.NEGROS_PPP, 0),
                vagas_imediatas=cg.vagas_imediatas,
                cadastro_reserva=cg.cadastro_reserva,
                possui_cadastro_reserva=cg.possui_cadastro_reserva,
                inscritos_ativos=inscritos_map.get(cg.codigo, 0),
            )
        )

    return CertameGestaoOut(
        id=str(c.pk),
        codigo=c.codigo,
        slug=c.slug,
        titulo=c.titulo,
        orgao_id=str(c.orgao_id),
        orgao_sigla=c.orgao.sigla,
        orgao_nome=c.orgao.nome,
        numero_edital=c.numero_edital,
        modalidade_certame=c.modalidade_certame,
        status=c.status,
        versao_vigente=c.versao_vigente,
        validade_meses=c.validade_meses,
        metodos_pagamento_aceitos=list(c.metodos_pagamento_aceitos or ["PIX", "BOLETO"]),
        exige_titulos_na_inscricao=c.exige_titulos_na_inscricao,
        contato_oficial_email=c.contato_oficial_email,
        edital_pdf_sha256=c.edital_pdf_sha256,
        tem_pdf_anexado=has_pdf,
        inscricao_aberta_agora=insc_aberta,
        visivel_externamente=bool(c.visivel_externamente),
        ocultado_motivo=c.ocultado_motivo or "",
        ocultado_em=c.ocultado_em.isoformat() if c.ocultado_em else "",
        ocultado_por_id=c.ocultado_por_id or "",
        elaborado_por_id=c.elaborado_por_id,
        ultimo_editor_id=c.ultimo_editor_id,
        homologado_por_id=c.homologado_por_id,
        updated_at=c.updated_at.isoformat(),
        cargos=cargos_out,
        cronograma=[
            EtapaGestaoOut(
                codigo_etapa=et.codigo_etapa,
                titulo=et.titulo,
                inicio_em=et.inicio_em.isoformat(),
                fim_em=et.fim_em.isoformat(),
                aberta_agora=et.is_open(now),
            )
            for et in etapas_list
        ],
        total_retificacoes=c.retificacoes.filter(archived_at__isnull=True).count(),
        total_revisoes=c.historico_edicoes.count(),
    )


@router.get("/", response=PanoramaEditaisGestaoOut)
def listar_panorama_editais(request: HttpRequest):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    orgaos = OrgaoContratante.objects.filter(archived_at__isnull=True).order_by("sigla")
    certames = (
        Certame.objects.select_related("orgao")
        .filter(archived_at__isnull=True)
        .order_by("-created_at")
    )
    return PanoramaEditaisGestaoOut(
        orgaos=[_serialize_orgao(o) for o in orgaos],
        certames=[_serialize_certame_gestao(c) for c in certames],
    )


@router.post("/analisar-pdf", response=AnaliseEditalPdfOut)
@transaction.atomic
def analisar_pdf_edital_orgao(
    request: HttpRequest,
    arquivo: UploadedFile = File(...),  # noqa: B008
):
    """Recebe o PDF enviado pelo órgão, valida `%PDF-`, grava em staging e extrai metadados."""
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL)

    raw_bytes = arquivo.read()
    try:
        mime, _ext, pdf_sha256 = validate_upload_magic_bytes(
            raw_bytes,
            max_bytes=MAX_EDITAL_PDF_BYTES,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    if mime != "application/pdf":
        raise HttpError(422, "Apenas arquivos PDF autênticos (%PDF-) são aceitos para editais.")

    strict_storage = not bool(getattr(settings, "DEBUG", False))
    try:
        save_normative_pdf(
            storage_key=staging_pdf_key(pdf_sha256),
            pdf_bytes=raw_bytes,
            strict_s3=strict_storage,
        )
    except NormativeStorageUnavailableError as exc:
        raise HttpError(503, str(exc)) from exc

    try:
        analise = extrair_metadados_edital_pdf(raw_bytes)
    except Exception as exc:
        raise HttpError(422, f"Não foi possível ler as páginas do PDF enviado: {exc}") from exc

    orgao_existente_id = ""
    if analise.orgao.cnpj and len(analise.orgao.cnpj) == 14:
        existing_org = OrgaoContratante.objects.filter(
            cnpj=analise.orgao.cnpj,
            archived_at__isnull=True,
        ).first()
        if existing_org is not None:
            orgao_existente_id = str(existing_org.pk)

    AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="EDITAL_PDF_ANALYZED",
        entity_type="EditalPdfStaging",
        entity_id=pdf_sha256[:32],
        after_hash=pdf_sha256,
        diff_payload={
            "paginas": analise.paginas,
            "tamanho_bytes": len(raw_bytes),
            "numero_edital": analise.numero_edital,
            "cargos_extraidos": len(analise.cargos),
            "etapas_extraidas": len(analise.cronograma),
        },
    )

    return AnaliseEditalPdfOut(
        pdf_sha256=pdf_sha256,
        nome_arquivo=arquivo.name or "edital.pdf",
        tamanho_bytes=len(raw_bytes),
        paginas=analise.paginas,
        orgao_existente_id=orgao_existente_id,
        sugestao_orgao=OrgaoSugestaoOut(
            nome=analise.orgao.nome,
            sigla=analise.orgao.sigla,
            cnpj=analise.orgao.cnpj,
            uf=analise.orgao.uf,
            esfera=analise.orgao.esfera,
        ),
        codigo_sugerido=analise.codigo_sugerido,
        numero_edital=analise.numero_edital,
        titulo_sugerido=analise.titulo_sugerido,
        modalidade_certame=analise.modalidade_certame,
        validade_meses=analise.validade_meses,
        metodos_pagamento_aceitos=analise.metodos_pagamento_aceitos,
        exige_titulos_na_inscricao=analise.exige_titulos_na_inscricao,
        contato_oficial_email=analise.contato_oficial_email,
        cota_pcd_percentual=analise.cota_pcd_percentual,
        cota_negros_percentual=analise.cota_negros_percentual,
        sugestao_cargos=[
            CargoSugestaoOut(
                codigo=cg.codigo,
                nome=cg.nome,
                escolaridade=cg.escolaridade,
                carga_horaria=cg.carga_horaria,
                remuneracao_inicial=cg.remuneracao_inicial,
                taxa_inscricao=cg.taxa_inscricao,
                vagas_ac=cg.vagas_ac,
                vagas_pcd=cg.vagas_pcd,
                vagas_ppp=cg.vagas_ppp,
                cadastro_reserva=cg.cadastro_reserva,
                possui_cadastro_reserva=cg.possui_cadastro_reserva,
            )
            for cg in analise.cargos
        ],
        sugestao_cronograma=[
            EtapaSugestaoOut(
                codigo_etapa=et.codigo_etapa,
                titulo=et.titulo,
                inicio_em=et.inicio_em,
                fim_em=et.fim_em,
            )
            for et in analise.cronograma
        ],
        alertas=analise.alertas,
    )


@router.get("/pdf-preview/{sha256}")
def visualizar_pdf_normativo_interno(request: HttpRequest, sha256: str):
    """Stream autenticado do PDF normativo para Split-View e conferência de homologação."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    sha_clean = sha256.strip().lower()
    if not SHA256_HEX_RE.match(sha_clean):
        raise HttpError(422, "Hash SHA-256 inválido.")

    cert = Certame.objects.filter(edital_pdf_sha256=sha_clean).first()
    pref_key = cert.edital_pdf_key if cert is not None else ""
    pdf_bytes = _resolve_pdf_bytes(sha_clean, preferred_key=pref_key)
    if pdf_bytes is None:
        raise HttpError(404, "Binário PDF não localizado no repositório normativo.")

    resp = HttpResponse(pdf_bytes, content_type="application/pdf")
    resp["Content-Disposition"] = f'inline; filename="edital-{sha_clean[:12]}.pdf"'
    resp["X-Document-SHA256"] = sha_clean
    resp["Cache-Control"] = "private, no-store, max-age=0"
    resp["X-Frame-Options"] = "SAMEORIGIN"
    return resp


@router.post("/orgaos", response={201: OrgaoAdminOut})
@transaction.atomic
def criar_orgao_contratante(request: HttpRequest, payload: OrgaoCreateIn):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL)
    cnpj_limpo = only_digits(payload.cnpj)
    if len(cnpj_limpo) != 14:
        raise HttpError(422, "CNPJ deve conter 14 dígitos numéricos.")
    existing = OrgaoContratante.objects.filter(cnpj=cnpj_limpo).first()
    if existing is not None:
        if existing.archived_at is not None:
            existing.archived_at = None
            existing.nome = payload.nome.strip()
            existing.sigla = payload.sigla.strip().upper()
            existing.uf = payload.uf.strip().upper()[:2]
            existing.esfera = payload.esfera
            existing.ativo = True
            existing.save()
            orgao = existing
        else:
            # Idempotência amigável no fluxo PDF-First: reutiliza o órgão ativo com mesmo CNPJ
            return Status(201, _serialize_orgao(existing))
    else:
        orgao = OrgaoContratante.objects.create(
            nome=payload.nome.strip(),
            sigla=payload.sigla.strip().upper(),
            cnpj=cnpj_limpo,
            uf=payload.uf.strip().upper()[:2],
            esfera=payload.esfera,
        )

    AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="ORGAO_CREATED",
        entity_type="OrgaoContratante",
        entity_id=str(orgao.pk),
        diff_payload={"sigla": orgao.sigla, "esfera": orgao.esfera},
    )
    return Status(201, _serialize_orgao(orgao))


@router.post("/certames", response={201: CertameGestaoOut})
@transaction.atomic
def criar_certame_rascunho(request: HttpRequest, payload: NovoCertameCompletoIn):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL)
    orgao = get_object_or_404(OrgaoContratante, pk=payload.orgao_id, archived_at__isnull=True)

    cod_upper = payload.codigo.strip().upper()
    slug = slugify(f"{orgao.sigla}-{cod_upper}")
    if (
        Certame.objects.filter(codigo=cod_upper).exists()
        or Certame.objects.filter(slug=slug).exists()
    ):
        raise HttpError(409, "Já existe certame cadastrado com este código/slug.")

    cargos_in: list[CargoDraftIn] = list(payload.cargos)
    if not cargos_in:
        if not payload.cargo_codigo.strip() or not payload.cargo_nome.strip():
            raise HttpError(422, "Informe ao menos um cargo para cadastrar o certame.")
        cargos_in = [
            CargoDraftIn(
                codigo=payload.cargo_codigo,
                nome=payload.cargo_nome,
                escolaridade=payload.cargo_escolaridade,
                carga_horaria=payload.carga_horaria,
                remuneracao_inicial=payload.remuneracao_inicial,
                taxa_inscricao=payload.taxa_inscricao,
                vagas_ac=payload.vagas_ac,
                vagas_ppp=payload.vagas_ppp,
                vagas_pcd=payload.vagas_pcd,
                cadastro_reserva=payload.cadastro_reserva,
            )
        ]

    etapas_in: list[EtapaDraftIn] = list(payload.etapas_cronograma)
    if not etapas_in:
        if payload.inscricao_inicio is None or payload.inscricao_fim is None:
            raise HttpError(422, "Informe o cronograma do certame (ao menos a etapa INSCRICAO).")
        etapas_in = [
            EtapaDraftIn(
                codigo_etapa="INSCRICAO",
                titulo="Período Oficial de Inscrições",
                inicio_em=payload.inscricao_inicio,
                fim_em=payload.inscricao_fim,
            )
        ]

    for et in etapas_in:
        if et.inicio_em >= et.fim_em:
            raise HttpError(
                422,
                f"Na etapa '{et.titulo}', a data/hora inicial deve ser anterior à final.",
            )

    seen_cargo_codes: set[str] = set()
    for cg in cargos_in:
        c_code = cg.codigo.strip().upper()
        if not c_code:
            raise HttpError(422, "Todos os cargos devem possuir um código identificador.")
        if c_code in seen_cargo_codes:
            raise HttpError(422, f"Código de cargo duplicado no rascunho: {c_code}.")
        seen_cargo_codes.add(c_code)

    pdf_sha = payload.edital_pdf_sha256.strip().lower()
    raw_pdf_bytes: bytes | None = None
    if payload.pdf_base64:
        try:
            raw_pdf_bytes = base64.b64decode(payload.pdf_base64)
            mime, _ext, computed_sha = validate_upload_magic_bytes(
                raw_pdf_bytes,
                max_bytes=MAX_EDITAL_PDF_BYTES,
            )
            if mime != "application/pdf":
                raise HttpError(422, "O arquivo normativo do edital deve ser um PDF autêntico.")
            pdf_sha = computed_sha
        except (ValueError, ValidationError) as exc:
            raise HttpError(422, f"PDF inválido: {exc}") from exc
    elif pdf_sha:
        raw_pdf_bytes = _resolve_pdf_bytes(pdf_sha)

    final_pdf_key = versioned_pdf_key(slug, 1, pdf_sha or "rascunho")
    if raw_pdf_bytes is not None and pdf_sha:
        save_normative_pdf(storage_key=final_pdf_key, pdf_bytes=raw_pdf_bytes)

    allowed_pay = [
        m.strip().upper()
        for m in (payload.metodos_pagamento_aceitos or ["PIX", "BOLETO"])
        if m.strip().upper() in {"PIX", "BOLETO", "GRU"}
    ] or ["BOLETO"]

    modalidade_val = (
        payload.modalidade_certame
        if payload.modalidade_certame in ModalidadeCertame.values
        else ModalidadeCertame.CONCURSO_PUBLICO
    )

    certame = Certame.objects.create(
        orgao=orgao,
        codigo=cod_upper,
        slug=slug,
        titulo=payload.titulo.strip(),
        numero_edital=payload.numero_edital.strip(),
        modalidade_certame=modalidade_val,
        validade_meses=max(1, min(60, payload.validade_meses)),
        metodos_pagamento_aceitos=allowed_pay,
        exige_titulos_na_inscricao=payload.exige_titulos_na_inscricao,
        contato_oficial_email=payload.contato_oficial_email.strip().lower(),
        status=CertameStatus.RASCUNHO,
        visivel_externamente=False,
        ocultado_motivo="Aguardando conferência no SSR Público e liberação externa.",
        edital_pdf_key=final_pdf_key,
        edital_pdf_sha256=pdf_sha,
        elaborado_por_id=principal.actor_id,
    )

    total_vagas_geral = 0
    for cg_in in cargos_in:
        vagas_cargo = cg_in.vagas_ac + cg_in.vagas_ppp + cg_in.vagas_pcd
        total_vagas_geral += vagas_cargo
        cargo = Cargo.objects.create(
            certame=certame,
            codigo=cg_in.codigo.strip().upper(),
            nome=cg_in.nome.strip(),
            escolaridade=cg_in.escolaridade.strip()[:255],
            carga_horaria=cg_in.carga_horaria.strip() or "40h",
            remuneracao_inicial=cg_in.remuneracao_inicial,
            taxa_inscricao=cg_in.taxa_inscricao,
            vagas_imediatas=vagas_cargo,
            cadastro_reserva=cg_in.cadastro_reserva,
            possui_cadastro_reserva=cg_in.possui_cadastro_reserva,
        )
        ReservaVaga.objects.bulk_create(
            [
                ReservaVaga(
                    cargo=cargo,
                    modalidade=ModalidadeVaga.AMPLA_CONCORRENCIA,
                    quantidade_vagas=cg_in.vagas_ac,
                ),
                ReservaVaga(
                    cargo=cargo,
                    modalidade=ModalidadeVaga.NEGROS_PPP,
                    quantidade_vagas=cg_in.vagas_ppp,
                ),
                ReservaVaga(
                    cargo=cargo,
                    modalidade=ModalidadeVaga.PCD,
                    quantidade_vagas=cg_in.vagas_pcd,
                ),
            ]
        )

    EtapaCronograma.objects.bulk_create(
        [
            EtapaCronograma(
                certame=certame,
                codigo_etapa=et_in.codigo_etapa.strip().upper()[:64],
                titulo=et_in.titulo.strip()[:200],
                inicio_em=et_in.inicio_em,
                fim_em=et_in.fim_em,
                publicada=True,
            )
            for et_in in etapas_in
        ]
    )

    audit_entry = AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="CERTAME_DRAFT_CREATED",
        entity_type="Certame",
        entity_id=str(certame.pk),
        after_hash=pdf_sha,
        diff_payload={
            "codigo": certame.codigo,
            "total_cargos": len(cargos_in),
            "total_etapas": len(etapas_in),
            "vagas_imediatas_total": total_vagas_geral,
            "metodos_pagamento": allowed_pay,
        },
    )
    snap_inicial = build_certame_snapshot(certame)
    CertameEdicaoHistorico.registrar_evento(
        certame=certame,
        tipo_evento=TipoEventoEdicaoCertame.CRIACAO_RASCUNHO,
        actor_id=principal.actor_id,
        actor_role=role,
        motivo="Cadastro inicial do certame no sistema",
        status_no_momento=certame.status,
        versao_antes=1,
        versao_depois=1,
        after_pdf_sha256=pdf_sha,
        after_snapshot=snap_inicial,
        diff_campos=[
            {
                "escopo": "CERTAME",
                "campo": "criacao",
                "rotulo": "Elaboração Inicial do Certame",
                "antes": "(Inexistente)",
                "depois": (
                    f"{certame.titulo} — {len(cargos_in)} cargo(s), "
                    f"{total_vagas_geral} vaga(s) imediatas e {len(etapas_in)} etapa(s)"
                ),
            }
        ],
        audit_entry_hash=audit_entry.entry_hash,
    )
    return Status(201, _serialize_certame_gestao(certame))


@router.get("/certames/{codigo}", response=CertameDetalheEdicaoOut)
def obter_certame_para_edicao(request: HttpRequest, codigo: str):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )
    orgaos = OrgaoContratante.objects.filter(archived_at__isnull=True).order_by("sigla")
    return CertameDetalheEdicaoOut(
        certame=_serialize_certame_gestao(certame),
        orgaos=[_serialize_orgao(o) for o in orgaos],
    )


@router.put("/certames/{codigo}", response=CertameGestaoOut)
def editar_certame_existente(
    request: HttpRequest,
    codigo: str,
    payload: EditarCertameIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL)

    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )
    orgao = get_object_or_404(OrgaoContratante, pk=payload.orgao_id, archived_at__isnull=True)

    pdf_sha = payload.edital_pdf_sha256.strip().lower() or certame.edital_pdf_sha256
    raw_pdf_bytes: bytes | None = None
    if payload.pdf_base64:
        try:
            raw_pdf_bytes = base64.b64decode(payload.pdf_base64)
            mime, _ext, computed_sha = validate_upload_magic_bytes(
                raw_pdf_bytes,
                max_bytes=MAX_EDITAL_PDF_BYTES,
            )
            if mime != "application/pdf":
                raise HttpError(422, "O arquivo normativo do edital deve ser um PDF autêntico.")
            pdf_sha = computed_sha
        except (ValueError, ValidationError) as exc:
            raise HttpError(422, f"PDF inválido: {exc}") from exc
    elif pdf_sha:
        raw_pdf_bytes = _resolve_pdf_bytes(pdf_sha)

    try:
        atualizado, _hist = aplicar_edicao_auditada_certame(
            certame_id=certame.pk,
            orgao=orgao,
            titulo=payload.titulo,
            numero_edital=payload.numero_edital,
            modalidade_certame=payload.modalidade_certame,
            validade_meses=payload.validade_meses,
            metodos_pagamento_aceitos=payload.metodos_pagamento_aceitos,
            exige_titulos_na_inscricao=payload.exige_titulos_na_inscricao,
            contato_oficial_email=payload.contato_oficial_email,
            edital_pdf_sha256=pdf_sha,
            raw_pdf_bytes=raw_pdf_bytes,
            cargos_in=[
                CargoEditSpec(
                    codigo=cg.codigo,
                    nome=cg.nome,
                    escolaridade=cg.escolaridade,
                    carga_horaria=cg.carga_horaria,
                    remuneracao_inicial=cg.remuneracao_inicial,
                    taxa_inscricao=cg.taxa_inscricao,
                    vagas_ac=cg.vagas_ac,
                    vagas_ppp=cg.vagas_ppp,
                    vagas_pcd=cg.vagas_pcd,
                    cadastro_reserva=cg.cadastro_reserva,
                    possui_cadastro_reserva=cg.possui_cadastro_reserva,
                )
                for cg in payload.cargos
            ],
            etapas_in=[
                EtapaEditSpec(
                    codigo_etapa=et.codigo_etapa,
                    titulo=et.titulo,
                    inicio_em=et.inicio_em,
                    fim_em=et.fim_em,
                )
                for et in payload.etapas_cronograma
            ],
            motivo=payload.motivo,
            actor_id=principal.actor_id,
            actor_role=role,
            expected_updated_at=payload.expected_updated_at,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        status_err = 409 if "Conflito de concorrência" in msg else 422
        raise HttpError(status_err, msg) from exc

    return _serialize_certame_gestao(atualizado)


@router.get("/certames/{codigo}/historico", response=CertameHistoricoListOut)
def listar_historico_edicoes_certame(request: HttpRequest, codigo: str):
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )
    revisoes = CertameEdicaoHistorico.objects.filter(certame=certame).order_by("-numero_revisao")
    return CertameHistoricoListOut(
        codigo=certame.codigo,
        slug=certame.slug,
        titulo=certame.titulo,
        numero_edital=certame.numero_edital,
        orgao_sigla=certame.orgao.sigla,
        orgao_nome=certame.orgao.nome,
        status=certame.status,
        versao_vigente=certame.versao_vigente,
        elaborado_por_id=certame.elaborado_por_id,
        ultimo_editor_id=certame.ultimo_editor_id,
        homologado_por_id=certame.homologado_por_id,
        revisoes=[
            RevisaoHistoricoOut(
                numero_revisao=rev.numero_revisao,
                tipo_evento=rev.tipo_evento,
                tipo_evento_label=rev.get_tipo_evento_display(),
                actor_id=rev.actor_id,
                actor_role=rev.actor_role,
                occurred_at=rev.occurred_at.isoformat(),
                motivo=rev.motivo,
                status_no_momento=rev.status_no_momento,
                versao_antes=rev.versao_antes,
                versao_depois=rev.versao_depois,
                before_pdf_sha256=rev.before_pdf_sha256,
                after_pdf_sha256=rev.after_pdf_sha256,
                diff_campos=[
                    DiffCampoOut(
                        escopo=str(d.get("escopo", "CERTAME")),
                        campo=str(d.get("campo", "")),
                        rotulo=str(d.get("rotulo", d.get("campo", ""))),
                        antes=str(d.get("antes", "")),
                        depois=str(d.get("depois", "")),
                    )
                    for d in (rev.diff_campos or [])
                ],
                audit_entry_hash=rev.audit_entry_hash,
            )
            for rev in revisoes
        ],
    )


@router.post("/certames/{codigo}/antecipar-inscricao", response=CertameGestaoOut)
@transaction.atomic
def antecipar_abertura_janela_inscricao(request: HttpRequest, codigo: str):
    """Abre a janela temporal `INSCRICAO` a partir do instante atual preservando histórico."""
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.GESTOR_EDITAL, SystemRole.HOMOLOGADOR)

    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )
    now = timezone.now()
    anterior = (
        EtapaCronograma.objects.select_for_update()
        .filter(
            certame=certame,
            codigo_etapa="INSCRICAO",
            superseded_by__isnull=True,
            archived_at__isnull=True,
        )
        .order_by("-inicio_em")
        .first()
    )
    antes_ini = anterior.inicio_em.isoformat() if anterior is not None else "(Sem etapa)"
    fim_alvo = (
        anterior.fim_em
        if (anterior is not None and anterior.fim_em > now + timedelta(hours=1))
        else now + timedelta(days=15)
    )
    titulo_alvo = anterior.titulo if anterior is not None else "Período de Inscrições"
    nova_janela = EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="INSCRICAO",
        titulo=titulo_alvo,
        inicio_em=now - timedelta(minutes=5),
        fim_em=fim_alvo,
        publicada=True,
    )
    if anterior is not None:
        anterior.superseded_by = nova_janela
        anterior.save(update_fields=["superseded_by", "updated_at"])

    audit_entry = AuditLogEntry.objects.create(
        actor_id=principal.actor_id,
        actor_role=role,
        action="CRONOGRAMA_INSCRICAO_OPENED_NOW",
        entity_type="EtapaCronograma",
        entity_id=str(nova_janela.pk),
        diff_payload={
            "certame_codigo": certame.codigo,
            "previous_stage_id": str(anterior.pk) if anterior else "",
            "inicio_em": nova_janela.inicio_em.isoformat(),
            "fim_em": nova_janela.fim_em.isoformat(),
        },
    )
    CertameEdicaoHistorico.registrar_evento(
        certame=certame,
        tipo_evento=TipoEventoEdicaoCertame.ALTERACAO_CRONOGRAMA,
        actor_id=principal.actor_id,
        actor_role=role,
        motivo="Antecipação auditada da abertura da janela de inscrições",
        status_no_momento=certame.status,
        versao_antes=certame.versao_vigente,
        versao_depois=certame.versao_vigente,
        before_pdf_sha256=certame.edital_pdf_sha256,
        after_pdf_sha256=certame.edital_pdf_sha256,
        diff_campos=[
            {
                "escopo": "CRONOGRAMA:INSCRICAO",
                "campo": "inicio_em",
                "rotulo": "Período de Inscrições — Abertura",
                "antes": antes_ini,
                "depois": nova_janela.inicio_em.isoformat(),
            }
        ],
        audit_entry_hash=audit_entry.entry_hash,
    )
    certame.refresh_from_db()
    return _serialize_certame_gestao(certame)


@router.post("/certames/{codigo}/transicionar", response=CertameGestaoOut)
def transicionar_status_certame(
    request: HttpRequest,
    codigo: str,
    payload: TransicaoCertameIn,
):
    principal: StaffPrincipal = request.auth
    if payload.novo_status in {CertameStatus.PUBLICADO, CertameStatus.HOMOLOGADO}:
        role = require_staff_roles(principal, SystemRole.HOMOLOGADOR)
    else:
        role = require_staff_roles(principal, SystemRole.HOMOLOGADOR, SystemRole.GESTOR_EDITAL)

    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )
    try:
        certame.transition_to(
            payload.novo_status,
            actor_id=principal.actor_id,
            actor_role=role,
            reason=payload.motivo.strip(),
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    except ValidationError as exc:
        raise HttpError(422, str(exc)) from exc

    return _serialize_certame_gestao(certame)


@router.post("/certames/{codigo}/retificar", response=CertameGestaoOut)
def publicar_retificacao_certame(
    request: HttpRequest,
    codigo: str,
    payload: PublicarRetificacaoIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, SystemRole.HOMOLOGADOR)
    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )
    sha_clean = payload.pdf_sha256.strip().lower()
    try:
        Retificacao.publicar_retificacao(
            certame=certame,
            resumo_publico=payload.resumo_publico.strip(),
            fundamentacao=payload.fundamentacao.strip(),
            pdf_storage_key=f"editais/{certame.slug}/retificacoes/{sha_clean}.pdf",
            pdf_sha256=sha_clean,
            diff_normativo={"resumo": payload.resumo_publico.strip()},
            elaborado_por_id=payload.elaborado_por_id.strip(),
            homologado_por_id=principal.actor_id,
            actor_role=role,
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    except ValidationError as exc:
        raise HttpError(422, str(exc)) from exc

    certame.refresh_from_db()
    return _serialize_certame_gestao(certame)


@router.get("/preview-ssr/{slug}", response=PreviewSsrCertameOut)
def obter_preview_ssr_certame(request: HttpRequest, slug: str):
    """Retorna os dados exatos da página pública para conferência prévia pela Gestão Interna."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(
        principal,
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    c = get_object_or_404(
        Certame.objects.select_related("orgao"),
        slug=slug,
        archived_at__isnull=True,
    )
    cargos = c.cargos.filter(archived_at__isnull=True).order_by("codigo")
    etapas = c.cronograma.filter(
        archived_at__isnull=True,
        superseded_by__isnull=True,
        publicada=True,
    ).order_by("inicio_em")
    rets = c.retificacoes.filter(archived_at__isnull=True).order_by("numero_sequencial")
    now = timezone.now()

    tem_pdf = _resolve_pdf_bytes(c.edital_pdf_sha256, preferred_key=c.edital_pdf_key) is not None
    roles_set = set(principal.roles)
    roles_list = sorted(roles_set)
    eh_gestor_ou_homol = bool(
        roles_set.intersection({SystemRole.GESTOR_EDITAL, SystemRole.HOMOLOGADOR})
    )
    eh_homologador = SystemRole.HOMOLOGADOR in roles_set

    return PreviewSsrCertameOut(
        codigo=c.codigo,
        slug=c.slug,
        titulo=c.titulo,
        orgao_nome=c.orgao.nome,
        orgao_sigla=c.orgao.sigla,
        numero_edital=c.numero_edital,
        modalidade_certame=c.modalidade_certame,
        status=c.status,
        versao_vigente=c.versao_vigente,
        validade_meses=c.validade_meses,
        metodos_pagamento_aceitos=list(c.metodos_pagamento_aceitos or ["PIX", "BOLETO"]),
        exige_titulos_na_inscricao=c.exige_titulos_na_inscricao,
        contato_oficial_email=c.contato_oficial_email,
        edital_pdf_sha256=c.edital_pdf_sha256,
        tem_pdf_oficial=tem_pdf,
        visivel_externamente=bool(c.visivel_externamente),
        ocultado_motivo=c.ocultado_motivo or "",
        ocultado_em=c.ocultado_em.isoformat() if c.ocultado_em else "",
        ocultado_por_id=c.ocultado_por_id or "",
        elaborado_por_id=c.elaborado_por_id,
        ultimo_editor_id=c.ultimo_editor_id,
        homologado_por_id=c.homologado_por_id,
        actor_id=principal.actor_id,
        actor_roles=roles_list,
        permite_alternar_visibilidade=eh_gestor_ou_homol and c.status != CertameStatus.ANULADO,
        permite_homologar=eh_homologador and c.status == CertameStatus.RASCUNHO,
        cargos=[
            PreviewSsrCargoOut(
                codigo=cg.codigo,
                nome=cg.nome,
                escolaridade=cg.escolaridade,
                carga_horaria=cg.carga_horaria,
                remuneracao_inicial=cg.remuneracao_inicial,
                taxa_inscricao=cg.taxa_inscricao,
                vagas_imediatas=cg.vagas_imediatas,
                cadastro_reserva=cg.cadastro_reserva,
                possui_cadastro_reserva=cg.possui_cadastro_reserva,
            )
            for cg in cargos
        ],
        cronograma=[
            PreviewSsrEtapaOut(
                codigo_etapa=e.codigo_etapa,
                titulo=e.titulo,
                inicio_em=e.inicio_em.isoformat(),
                fim_em=e.fim_em.isoformat(),
                aberta_agora=e.is_open(now),
            )
            for e in etapas
        ],
        retificacoes=[
            PreviewSsrRetificacaoOut(
                numero_sequencial=r.numero_sequencial,
                resumo_publico=r.resumo_publico,
                pdf_sha256=r.pdf_sha256,
                publicada_em=r.publicada_em.isoformat(),
            )
            for r in rets
        ],
    )


@router.post("/certames/{codigo}/visibilidade-externa", response=CertameGestaoOut)
@transaction.atomic
def alterar_visibilidade_externa_certame(
    request: HttpRequest,
    codigo: str,
    payload: AlterarVisibilidadeExternaIn,
):
    """Ativa ('Liberar Edital') ou desativa ('Retirar do Ar por Contingência') o edital público."""
    principal: StaffPrincipal = request.auth
    certame = get_object_or_404(
        Certame.objects.select_related("orgao"),
        codigo=codigo,
        archived_at__isnull=True,
    )

    try:
        if (
            payload.visivel_externamente
            and payload.homologar_se_rascunho
            and certame.status == CertameStatus.RASCUNHO
        ):
            role = require_staff_roles(principal, SystemRole.HOMOLOGADOR)
            certame.transition_to(
                CertameStatus.PUBLICADO,
                actor_id=principal.actor_id,
                actor_role=role,
                reason=payload.motivo.strip()
                or "Homologação após conferência prévia no SSR Público",
            )
        else:
            role = require_staff_roles(
                principal,
                SystemRole.HOMOLOGADOR,
                SystemRole.GESTOR_EDITAL,
            )

        certame.alterar_visibilidade_externa(
            visivel=payload.visivel_externamente,
            actor_id=principal.actor_id,
            actor_role=role,
            motivo=payload.motivo.strip(),
        )
    except PermissionDenied as exc:
        raise HttpError(403, str(exc)) from exc
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    certame.refresh_from_db()
    return _serialize_certame_gestao(certame)
