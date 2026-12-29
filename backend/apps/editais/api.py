"""Endpoints públicos SSR/SEO de Editais (listagem, detalhes, PDF oficial e retificações)."""

from decimal import Decimal
from pathlib import Path

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from ninja.errors import HttpError

from apps.core_audit.lgpd import compute_sha256_bytes
from apps.editais.models import SHA256_HEX_RE, Certame, CertameStatus
from apps.editais.storage import read_normative_pdf_by_sha256, save_normative_pdf, staging_pdf_key

router = Router(tags=["Editais Públicos"])

FIXTURE_PDF_PATH = (
    Path(__file__).resolve().parent / "fixtures" / "edital_buriti_dos_lopes_002_2026.pdf"
)

PUBLIC_STATUSES = (
    CertameStatus.PUBLICADO,
    CertameStatus.INSCRICOES_ABERTAS,
    CertameStatus.EM_AVALIACAO,
    CertameStatus.HOMOLOGADO,
    CertameStatus.EM_CONVOCACAO,
    CertameStatus.ENCERRADO,
    CertameStatus.SUSPENSO,
)


class PublicCertameOut(Schema):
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


class PublicCargoOut(Schema):
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_imediatas: int
    cadastro_reserva: int
    possui_cadastro_reserva: bool


class PublicEtapaOut(Schema):
    codigo_etapa: str
    titulo: str
    inicio_em: str
    fim_em: str
    aberta_agora: bool


class PublicRetificacaoOut(Schema):
    numero_sequencial: int
    resumo_publico: str
    pdf_sha256: str
    publicada_em: str


class PublicCertameDetailOut(PublicCertameOut):
    cargos: list[PublicCargoOut]
    cronograma: list[PublicEtapaOut]
    retificacoes: list[PublicRetificacaoOut]


def _get_public_pdf_bytes(certame: Certame) -> bytes | None:
    sha_clean = (certame.edital_pdf_sha256 or "").strip().lower()
    if not SHA256_HEX_RE.match(sha_clean):
        return None
    stored = read_normative_pdf_by_sha256(
        sha256_hex=sha_clean,
        preferred_key=certame.edital_pdf_key,
    )
    if stored is not None:
        return stored
    if FIXTURE_PDF_PATH.exists():
        raw = FIXTURE_PDF_PATH.read_bytes()
        if compute_sha256_bytes(raw) == sha_clean:
            save_normative_pdf(storage_key=staging_pdf_key(sha_clean), pdf_bytes=raw)
            return raw
    return None


@router.get("/", response=list[PublicCertameOut], auth=None)
def listar_editais_publicos(request):
    qs = (
        Certame.objects.select_related("orgao")
        .filter(
            status__in=PUBLIC_STATUSES,
            visivel_externamente=True,
            archived_at__isnull=True,
        )
        .order_by("-publicado_em", "-created_at")
    )
    return [
        PublicCertameOut(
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
            tem_pdf_oficial=_get_public_pdf_bytes(c) is not None,
        )
        for c in qs
    ]


@router.get("/{slug}/pdf", auth=None)
def baixar_pdf_oficial_edital(request, slug: str):
    """Disponibiliza o PDF oficial somente após homologação pública e liberação externa."""
    c = get_object_or_404(
        Certame,
        slug=slug,
        status__in=PUBLIC_STATUSES,
        visivel_externamente=True,
        archived_at__isnull=True,
    )
    pdf_bytes = _get_public_pdf_bytes(c)
    if pdf_bytes is None:
        raise HttpError(404, "Arquivo PDF oficial ainda não anexado a esta versão do edital.")

    resp = HttpResponse(pdf_bytes, content_type="application/pdf")
    resp["Content-Disposition"] = f'inline; filename="{c.slug}-v{c.versao_vigente}.pdf"'
    resp["X-Document-SHA256"] = c.edital_pdf_sha256
    resp["Cache-Control"] = "public, max-age=300"
    return resp


@router.get("/{slug}", response=PublicCertameDetailOut, auth=None)
def detalhar_edital_publico(request, slug: str):
    c = get_object_or_404(
        Certame.objects.select_related("orgao"),
        slug=slug,
        status__in=PUBLIC_STATUSES,
        visivel_externamente=True,
        archived_at__isnull=True,
    )
    cargos = c.cargos.filter(archived_at__isnull=True).order_by("codigo")
    etapas = c.cronograma.filter(
        archived_at__isnull=True,
        superseded_by__isnull=True,
        publicada=True,
    ).order_by("inicio_em")
    rets = c.retificacoes.filter(archived_at__isnull=True).order_by("numero_sequencial")

    return PublicCertameDetailOut(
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
        tem_pdf_oficial=_get_public_pdf_bytes(c) is not None,
        cargos=[
            PublicCargoOut(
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
            PublicEtapaOut(
                codigo_etapa=e.codigo_etapa,
                titulo=e.titulo,
                inicio_em=e.inicio_em.isoformat(),
                fim_em=e.fim_em.isoformat(),
                aberta_agora=e.is_open(),
            )
            for e in etapas
        ],
        retificacoes=[
            PublicRetificacaoOut(
                numero_sequencial=r.numero_sequencial,
                resumo_publico=r.resumo_publico,
                pdf_sha256=r.pdf_sha256,
                publicada_em=r.publicada_em.isoformat(),
            )
            for r in rets
        ],
    )
