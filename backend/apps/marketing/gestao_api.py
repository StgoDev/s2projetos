"""API Administrativa RBAC do Módulo de Marketing (`/api/v1/gestao/marketing/`)."""

from __future__ import annotations

from django.core.exceptions import ValidationError
from django.db.models import Count, Q
from django.http import HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from ninja import File, Router, Schema, UploadedFile
from ninja.errors import HttpError
from ninja.responses import Status

from apps.accounts.auth import StaffPrincipal, require_staff_roles, staff_auth
from apps.accounts.models import SystemRole
from apps.core_audit.services import format_datetime_brt
from apps.editais.models import Certame, CertameStatus
from apps.marketing.models import (
    ConfiguracaoInstitucionalMarketing,
    PublicacaoMarketing,
    SolicitacaoPropostaOrgao,
    StatusSolicitacaoOrgao,
)
from apps.marketing.services import (
    MarketingAdminService,
    MarketingVitrineService,
    PerformanceInsightEngine,
)
from apps.marketing.storage import MarketingSocialImageStorage

router = Router(tags=["Gestão Interna — Marketing, Notícias & Tráfego"], auth=staff_auth)

READ_ROLES = (
    SystemRole.MARKETING_COMUNICACAO,
    SystemRole.GESTOR_EDITAL,
    SystemRole.HOMOLOGADOR,
    SystemRole.AUDITOR_CONTROLE_INTERNO,
)
WRITE_ROLES = (
    SystemRole.MARKETING_COMUNICACAO,
    SystemRole.GESTOR_EDITAL,
    SystemRole.HOMOLOGADOR,
)


class CompromissoHeroIn(Schema):
    titulo: str
    descricao: str


class ConfiguracaoMarketingUpdateIn(Schema):
    nome_fantasia: str
    razao_social: str = ""
    cnpj: str = ""
    cidade_uf: str = ""
    email_institucional: str = ""
    email_suporte_candidato: str = ""
    telefone_whatsapp: str = ""
    horario_atendimento_brt: str = ""
    hero_tag_padrao: str = ""
    hero_titulo_padrao: str
    hero_descricao_padrao: str = ""
    compromissos_padrao: list[CompromissoHeroIn] = []
    seo_titulo: str = ""
    seo_descricao: str = ""
    gtm_container_id: str = ""
    ga4_measurement_id: str = ""
    meta_pixel_id: str = ""
    google_ads_id: str = ""
    linkedin_partner_id: str = ""
    clarity_project_id: str = ""
    banner_consentimento_ativo: bool = True
    priorizar_hero_por_uf_visitante: bool = False


class PublicacaoMarketingIn(Schema):
    titulo: str
    categoria: str = "COMUNICADO_OFICIAL"
    selo_editorial: str = ""
    resumo_hero: str
    conteudo_completo: str
    posicao_vitrine: str = "HERO_NOTICIA"
    certame_codigo: str = ""
    cta_texto: str = ""
    cta_url: str = ""
    utm_campaign: str = ""
    imagem_social_sha256: str = ""
    imagem_social_alt: str = ""
    remover_imagem_social: bool = False
    ordem_prioridade: int = 10
    visivel_externamente: bool = True
    publicar_em: str = ""
    expirar_em: str = ""


class AlterarVisibilidadePublicacaoIn(Schema):
    visivel_externamente: bool
    motivo: str = ""


class ArquivarPublicacaoIn(Schema):
    motivo: str


class AtualizarStatusB2gIn(Schema):
    novo_status: str
    observacao_interna: str = ""


def _serialize_solicitacao_b2g(s: SolicitacaoPropostaOrgao) -> dict:
    _, dt_brt, hr_brt, dh_brt = format_datetime_brt(s.created_at)
    return {
        "id": str(s.pk),
        "protocolo": s.protocolo,
        "orgao_nome": s.orgao_nome,
        "municipio_uf": s.municipio_uf,
        "nome_contato": s.nome_contato,
        "cargo_contato": s.cargo_contato,
        "email_institucional": s.email_institucional,
        "telefone": s.telefone,
        "escopo_demanda": s.escopo_demanda,
        "utm_source": s.utm_source,
        "utm_campaign": s.utm_campaign,
        "status": s.status,
        "status_label": s.get_status_display(),
        "observacao_interna": s.observacao_interna,
        "atendido_por_id": s.atendido_por_id,
        "data_brt": dt_brt,
        "hora_brt": hr_brt,
        "data_hora_brt": dh_brt,
    }


@router.get("/")
def obter_panorama_gestao_marketing(request: HttpRequest, q: str = ""):
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, *READ_ROLES)

    cfg = ConfiguracaoInstitucionalMarketing.obter_vigente()
    now = timezone.now()

    pubs_qs = PublicacaoMarketing.objects.select_related(
        "certame", "certame__orgao"
    ).filter(archived_at__isnull=True)

    termo = (q or "").strip()
    if termo:
        pubs_qs = pubs_qs.filter(
            Q(titulo__icontains=termo)
            | Q(resumo_hero__icontains=termo)
            | Q(selo_editorial__icontains=termo)
            | Q(slug__icontains=termo)
            | Q(certame__codigo__icontains=termo)
        )

    pubs_list = [
        MarketingVitrineService.serialize_publicacao(p, now)
        for p in pubs_qs.order_by("ordem_prioridade", "-publicar_em")[:100]
    ]

    b2g_base = SolicitacaoPropostaOrgao.objects.filter(archived_at__isnull=True)
    b2g_counts = b2g_base.aggregate(
        total=Count("id"),
        novas=Count("id", filter=Q(status=StatusSolicitacaoOrgao.NOVA)),
        em_atendimento=Count("id", filter=Q(status=StatusSolicitacaoOrgao.EM_ATENDIMENTO)),
    )
    b2g_items = [_serialize_solicitacao_b2g(s) for s in b2g_base.order_by("-created_at")[:60]]

    certames_opts = [
        {
            "codigo": c.codigo,
            "slug": c.slug,
            "titulo": c.titulo,
            "status": c.status,
            "visivel_externamente": c.visivel_externamente,
        }
        for c in Certame.objects.filter(archived_at__isnull=True)
        .exclude(status=CertameStatus.ANULADO)
        .order_by("-created_at")
    ]

    return {
        "institucional": MarketingVitrineService.serialize_configuracao(cfg),
        "ferramentas_trafego": MarketingVitrineService.serialize_ferramentas_trafego(cfg),
        "publicacoes": pubs_list,
        "trafego_30d": MarketingAdminService.consolidar_trafego_ultimos_dias(30),
        "estatisticas_performance": PerformanceInsightEngine.consolidar_painel(dias=30),
        "solicitacoes_b2g": {
            "contadores": {
                "novas": int(b2g_counts["novas"] or 0),
                "em_atendimento": int(b2g_counts["em_atendimento"] or 0),
                "total": int(b2g_counts["total"] or 0),
            },
            "items": b2g_items,
        },
        "certames_disponiveis": certames_opts,
    }


@router.get("/estatisticas-performance")
def obter_estatisticas_usuarios_e_performance(request: HttpRequest, dias: int = 30):
    """Retorna painel consolidado de consentimento LGPD, perfil de uso e Web Vitals."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, *READ_ROLES)
    return PerformanceInsightEngine.consolidar_painel(dias=dias)


@router.get("/preview-vitrine")
def obter_preview_ssr_vitrine_marketing(request: HttpRequest):
    """Prévia autenticada para `http://localhost:3000/?preview_marketing=1`."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, *READ_ROLES)
    return MarketingVitrineService.obter_vitrine(modo_preview_staff=True)


@router.get("/preview-noticia/{slug}")
def obter_preview_ssr_noticia(request: HttpRequest, slug: str):
    """Prévia autenticada de notícia/comunicado antes da liberação externa."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, *READ_ROLES)
    pub = get_object_or_404(
        PublicacaoMarketing.objects.select_related("certame", "certame__orgao"),
        slug=slug,
        archived_at__isnull=True,
    )
    return MarketingVitrineService.serialize_publicacao(pub, timezone.now())


@router.put("/configuracao")
def atualizar_dados_oficiais_e_tags_marketing(
    request: HttpRequest,
    payload: ConfiguracaoMarketingUpdateIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    try:
        cfg = MarketingAdminService.atualizar_configuracao(
            dados=payload.dict(),
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return {
        "ok": True,
        "institucional": MarketingVitrineService.serialize_configuracao(cfg),
        "ferramentas_trafego": MarketingVitrineService.serialize_ferramentas_trafego(cfg),
    }


@router.post("/upload-imagem-social", response={201: dict})
def enviar_imagem_social_marketing(
    request: HttpRequest,
    arquivo: UploadedFile = File(...),  # noqa: B008
):
    """Recebe imagem opcional (PNG/JPG/WebP <= 5MB) para OpenGraph e Links UTM."""
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    try:
        raw_bytes = arquivo.read()
        result = MarketingAdminService.registrar_upload_imagem_social(
            raw_bytes=raw_bytes,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return Status(201, result)


@router.get("/midia/{sha256}")
def obter_midia_social_preview_staff(request: HttpRequest, sha256: str):
    """Entrega imagem social autenticada para pré-visualização administrativa."""
    principal: StaffPrincipal = request.auth
    require_staff_roles(principal, *READ_ROLES)
    pub = PublicacaoMarketing.objects.filter(imagem_social_sha256=sha256.lower()).first()
    pref_key = pub.imagem_social_key if pub else ""
    found = MarketingSocialImageStorage.read_social_image(
        sha256_hex=sha256,
        preferred_key=pref_key,
    )
    if found is None:
        raise HttpError(404, "Imagem de compartilhamento não encontrada.")
    raw_bytes, mime, _ = found
    resp = HttpResponse(raw_bytes, content_type=mime)
    resp["X-Content-Type-Options"] = "nosniff"
    resp["Cache-Control"] = "private, max-age=300"
    return resp


@router.post("/publicacoes", response={201: dict})
def criar_publicacao_marketing(request: HttpRequest, payload: PublicacaoMarketingIn):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    try:
        pub = MarketingAdminService.salvar_publicacao(
            dados=payload.dict(),
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except (ValidationError, ValueError) as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return Status(201, MarketingVitrineService.serialize_publicacao(pub))


@router.put("/publicacoes/{pub_id}")
def editar_publicacao_marketing(
    request: HttpRequest,
    pub_id: str,
    payload: PublicacaoMarketingIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    get_object_or_404(PublicacaoMarketing, pk=pub_id, archived_at__isnull=True)
    try:
        pub = MarketingAdminService.salvar_publicacao(
            dados=payload.dict(),
            actor_id=principal.actor_id,
            actor_role=role,
            pub_id=pub_id,
        )
    except (ValidationError, ValueError) as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return MarketingVitrineService.serialize_publicacao(pub)


@router.post("/publicacoes/{pub_id}/visibilidade")
def alterar_visibilidade_publicacao_marketing(
    request: HttpRequest,
    pub_id: str,
    payload: AlterarVisibilidadePublicacaoIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    pub = get_object_or_404(
        PublicacaoMarketing.objects.select_related("certame", "certame__orgao"),
        pk=pub_id,
        archived_at__isnull=True,
    )
    try:
        pub.alterar_visibilidade(
            visivel=payload.visivel_externamente,
            motivo=payload.motivo,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return MarketingVitrineService.serialize_publicacao(pub)


@router.post("/publicacoes/{pub_id}/arquivar")
def arquivar_publicacao_marketing(
    request: HttpRequest,
    pub_id: str,
    payload: ArquivarPublicacaoIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    pub = get_object_or_404(PublicacaoMarketing, pk=pub_id, archived_at__isnull=True)
    try:
        MarketingAdminService.arquivar_publicacao(
            pub=pub,
            motivo=payload.motivo,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return {"ok": True, "id": pub_id}


@router.post("/solicitacoes-b2g/{sol_id}/status")
def atualizar_atendimento_solicitacao_b2g(
    request: HttpRequest,
    sol_id: str,
    payload: AtualizarStatusB2gIn,
):
    principal: StaffPrincipal = request.auth
    role = require_staff_roles(principal, *WRITE_ROLES)
    sol = get_object_or_404(SolicitacaoPropostaOrgao, pk=sol_id)
    try:
        updated = MarketingAdminService.atualizar_status_solicitacao_b2g(
            sol=sol,
            novo_status=payload.novo_status,
            observacao_interna=payload.observacao_interna,
            actor_id=principal.actor_id,
            actor_role=role,
        )
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc

    return _serialize_solicitacao_b2g(updated)
