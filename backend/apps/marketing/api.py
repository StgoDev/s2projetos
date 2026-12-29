"""Endpoints Públicos de Marketing, Vitrine do Hero, Notícias, Telemetria LGPD e Canal B2G."""

from __future__ import annotations

from django.core.exceptions import ValidationError
from django.http import HttpRequest, HttpResponse
from django.utils import timezone
from ninja import Router, Schema
from ninja.errors import HttpError
from ninja.responses import Status

from apps.marketing.geolocation import GeoLocationResolver
from apps.marketing.models import (
    VALID_ROTA_GRUPOS,
    MetricaConsentimentoDiaria,
    MetricaGeograficaDiaria,
    MetricaPerfilAcessoDiaria,
    MetricaPerformanceRotaDiaria,
    MetricaTrafegoDiaria,
    TipoDecisaoConsentimentoLgpd,
    TipoEventoTrafego,
)
from apps.marketing.services import (
    OFFICIAL_TZ,
    MarketingAdminService,
    MarketingVitrineService,
)
from apps.marketing.storage import SHA256_HEX_RE, MarketingSocialImageStorage

router = Router(tags=["Vitrine Pública — Marketing, Notícias & Tráfego"], auth=None)


class EventoTrafegoPublicoIn(Schema):
    tipo_evento: str
    utm_source: str = ""
    utm_medium: str = ""
    utm_campaign: str = ""
    dispositivo: str = "desktop"
    slug_referencia: str = ""


class ConsentimentoLgpdPublicoIn(Schema):
    decisao: str


class TelemetriaPerformancePublicaIn(Schema):
    rota_grupo: str
    dispositivo: str = "desktop"
    tipo_conexao: str = "nao_informada"
    ttfb_ms: int = 0
    lcp_ms: int = 0
    dom_interactive_ms: int = 0


class SolicitacaoPropostaPublicaIn(Schema):
    orgao_nome: str
    municipio_uf: str
    nome_contato: str
    cargo_contato: str = ""
    email_institucional: str
    telefone: str
    escopo_demanda: str
    utm_source: str = ""
    utm_campaign: str = ""


@router.get("/vitrine")
def obter_vitrine_publica_marketing(request: HttpRequest, uf: str = ""):
    """Retorna dados institucionais, destaques do `.hero-banner`, mural de notícias e tags LGPD."""
    return MarketingVitrineService.obter_vitrine(
        modo_preview_staff=False,
        uf_visitante=uf,
    )


@router.get("/noticias")
def listar_noticias_publicas(request: HttpRequest, categoria: str = ""):
    """Lista todas as notícias, comunicados e campanhas vigentes para `/noticias`."""
    now = timezone.now()
    qs = MarketingVitrineService.build_public_active_queryset(now)
    cat = (categoria or "").strip().upper()
    if cat:
        qs = qs.filter(categoria=cat)
    return [MarketingVitrineService.serialize_publicacao(p, now) for p in qs[:60]]


@router.get("/noticias/{slug}")
def obter_detalhe_noticia_publica(request: HttpRequest, slug: str):
    """Retorna notícia/comunicado público vigente ou HTTP 404 caso indisponível/expirado."""
    now = timezone.now()
    pub = MarketingVitrineService.build_public_active_queryset(now).filter(slug=slug).first()
    if pub is None:
        raise HttpError(404, "Notícia ou comunicado oficial não encontrado ou indisponível.")
    return MarketingVitrineService.serialize_publicacao(pub, now)


@router.get("/midia/{sha256}")
def obter_midia_social_publica(request: HttpRequest, sha256: str):
    """Entrega imagem social OpenGraph/UTM vinculada a publicação pública vigente."""
    sha_clean = (sha256 or "").strip().lower()
    if not SHA256_HEX_RE.fullmatch(sha_clean):
        raise HttpError(404, "Mídia não encontrada.")
    now = timezone.now()
    pub = (
        MarketingVitrineService.build_public_active_queryset(now)
        .filter(imagem_social_sha256=sha_clean)
        .first()
    )
    if pub is None:
        raise HttpError(404, "Imagem não disponível publicamente.")
    found = MarketingSocialImageStorage.read_social_image(
        sha256_hex=sha_clean,
        preferred_key=pub.imagem_social_key,
    )
    if found is None:
        raise HttpError(404, "Arquivo de imagem não localizado.")
    raw_bytes, mime, _ = found
    resp = HttpResponse(raw_bytes, content_type=mime)
    resp["X-Content-Type-Options"] = "nosniff"
    resp["Cache-Control"] = "public, max-age=86400, immutable"
    return resp


@router.post("/trafego/evento")
def registrar_evento_trafego_anonimo(request: HttpRequest, payload: EventoTrafegoPublicoIn):
    """Registra métrica First-Party agregada e anônima (sem PII) para funil de marketing."""
    ev = (payload.tipo_evento or "").strip().upper()
    if ev not in TipoEventoTrafego.values:
        raise HttpError(400, "Tipo de evento de tráfego inválido.")
    MetricaTrafegoDiaria.registrar_evento_agregado(
        data_brt=timezone.localdate(),
        tipo_evento=ev,
        utm_source=payload.utm_source,
        utm_medium=payload.utm_medium,
        utm_campaign=payload.utm_campaign,
        dispositivo=payload.dispositivo,
        slug_referencia=payload.slug_referencia,
    )

    uf_detectada = ""
    macro_detectada = ""
    if request.headers.get("X-S2-Geo-Allowed") == "1":
        geo = GeoLocationResolver.resolve(
            request,
            slug_referencia=payload.slug_referencia,
        )
        MetricaGeograficaDiaria.registrar_evento_geografico(
            data_brt=timezone.localdate(),
            tipo_evento=ev,
            uf_origem=geo.uf_origem,
            macro_regiao=geo.macro_regiao,
            cidade_polo=geo.cidade_polo,
            uf_interesse_certame=geo.uf_interesse_certame,
            utm_source=payload.utm_source,
            utm_campaign=payload.utm_campaign,
        )
        if geo.is_brazil_uf:
            uf_detectada = geo.uf_origem
            macro_detectada = geo.macro_regiao

    return {
        "ok": True,
        "uf_detectada": uf_detectada,
        "macro_regiao": macro_detectada,
    }


@router.post("/telemetria/consentimento")
def registrar_preferencia_consentimento_lgpd(
    request: HttpRequest,
    payload: ConsentimentoLgpdPublicoIn,
):
    """Contabiliza de forma 100% anônima a decisão de privacidade escolhida pelo usuário."""
    dec = (payload.decisao or "").strip().upper()
    if dec not in TipoDecisaoConsentimentoLgpd.values:
        raise HttpError(400, "Categoria de decisão LGPD inválida.")
    MetricaConsentimentoDiaria.registrar_decisao(
        data_brt=timezone.localdate(),
        decisao=dec,
    )
    return {"ok": True}


@router.post("/telemetria/performance")
def registrar_telemetria_performance_anonima(
    request: HttpRequest,
    payload: TelemetriaPerformancePublicaIn,
):
    """Registra amostra anônima de Web Vitals (TTFB/LCP) e perfil técnico sob consentimento."""
    rg = (payload.rota_grupo or "").strip().lower()
    if rg not in VALID_ROTA_GRUPOS:
        raise HttpError(400, "Grupo de rota inválido para telemetria pública.")

    agora_brt = timezone.now().astimezone(OFFICIAL_TZ)
    data_hoje = agora_brt.date()

    MetricaPerfilAcessoDiaria.registrar_acesso(
        data_brt=data_hoje,
        rota_grupo=rg,
        dispositivo=(payload.dispositivo or "desktop").strip().lower(),
        tipo_conexao=(payload.tipo_conexao or "nao_informada").strip().lower(),
        hora_brt=agora_brt.hour,
    )

    if payload.ttfb_ms > 0 or payload.lcp_ms > 0:
        MetricaPerformanceRotaDiaria.registrar_amostra(
            data_brt=data_hoje,
            rota_grupo=rg,
            dispositivo=(payload.dispositivo or "desktop").strip().lower(),
            ttfb_ms=payload.ttfb_ms,
            lcp_ms=payload.lcp_ms,
            dom_interactive_ms=payload.dom_interactive_ms,
        )

    return {"ok": True}


@router.post("/proposta-orgao", response={201: dict})
def enviar_solicitacao_proposta_orgao_b2g(
    request: HttpRequest,
    payload: SolicitacaoPropostaPublicaIn,
):
    """Registra solicitação institucional de proposta técnica enviada por Órgão Público."""
    try:
        sol = MarketingAdminService.registrar_solicitacao_proposta_b2g(payload.dict())
    except ValidationError as exc:
        msg = exc.messages[0] if hasattr(exc, "messages") and exc.messages else str(exc)
        raise HttpError(422, msg) from exc
    return Status(
        201,
        {
            "ok": True,
            "protocolo": sol.protocolo,
            "orgao_nome": sol.orgao_nome,
        },
    )
