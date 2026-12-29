"""Serviços OOP de domínio para Vitrine Editorial do Hero, Notícias, Tráfego LGPD e Canal B2G."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone

from apps.core_audit.models import AuditLogEntry
from apps.core_audit.services import format_datetime_brt
from apps.editais.models import Certame, CertameStatus
from apps.marketing.geolocation import (
    MACRO_REGIAO_LABELS,
    MIN_CITY_K_ANONYMITY,
    UF_NAMES,
    GeoLocationResolver,
    normalize_brazilian_uf,
)
from apps.marketing.models import (
    CategoriaPublicacaoMarketing,
    ConfiguracaoInstitucionalMarketing,
    FaixaHorariaBrt,
    MetricaConsentimentoDiaria,
    MetricaGeograficaDiaria,
    MetricaPerfilAcessoDiaria,
    MetricaPerformanceRotaDiaria,
    MetricaTrafegoDiaria,
    PosicaoVitrineMarketing,
    PublicacaoMarketing,
    SolicitacaoPropostaOrgao,
    StatusSolicitacaoOrgao,
    TipoDecisaoConsentimentoLgpd,
    TipoEventoTrafego,
    default_compromissos_hero,
)
from apps.marketing.storage import SHA256_HEX_RE, MarketingSocialImageStorage

OFFICIAL_TZ = ZoneInfo("America/Sao_Paulo")
SAFE_TAG_ID_RE = re.compile(r"^[A-Za-z0-9_-]{3,32}$")


def _validate_optional_tag_id(raw: str, label: str, required_prefix: str = "") -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if not SAFE_TAG_ID_RE.fullmatch(val):
        raise ValidationError(f"Identificador inválido em {label}: use apenas letras, números e -.")
    if required_prefix and not val.upper().startswith(required_prefix.upper()):
        raise ValidationError(f"{label} deve iniciar com '{required_prefix}'.")
    return val


class MarketingVitrineService:
    """Monta a vitrine pública SSR (e prévia administrativa) com fallback institucional."""

    @staticmethod
    def build_public_active_queryset(ref_now: datetime | None = None):
        now = ref_now or timezone.now()
        return (
            PublicacaoMarketing.objects.select_related("certame", "certame__orgao")
            .filter(
                archived_at__isnull=True,
                visivel_externamente=True,
                publicar_em__lte=now,
            )
            .filter(Q(expirar_em__isnull=True) | Q(expirar_em__gte=now))
            .filter(
                Q(certame__isnull=True)
                | (
                    Q(certame__archived_at__isnull=True)
                    & Q(certame__visivel_externamente=True)
                    & ~Q(certame__status__in=[CertameStatus.RASCUNHO, CertameStatus.ANULADO])
                )
            )
            .order_by("ordem_prioridade", "-publicar_em", "-created_at")
        )

    @classmethod
    def serialize_publicacao(
        cls,
        pub: PublicacaoMarketing,
        ref_now: datetime | None = None,
    ) -> dict:
        _, data_pub, hora_pub, dh_pub = format_datetime_brt(pub.publicar_em)
        _, exp_data, _, exp_dh = format_datetime_brt(pub.expirar_em)
        cert = pub.certame
        cert_info = None
        if cert is not None:
            cert_info = {
                "codigo": cert.codigo,
                "slug": cert.slug,
                "titulo": cert.titulo,
                "numero_edital": cert.numero_edital,
                "orgao_sigla": cert.orgao.sigla if cert.orgao_id else "",
                "visivel_externamente": bool(cert.visivel_externamente),
            }

        cta_url = pub.cta_url.strip()
        if not cta_url:
            if cert is not None and cert.visivel_externamente:
                cta_url = f"/editais/{cert.slug}"
            else:
                cta_url = f"/noticias/{pub.slug}"

        cta_texto = pub.cta_texto.strip() or (
            "Ver Edital e Inscrições" if cert is not None else "Ler Comunicado Completo"
        )
        selo = pub.selo_editorial.strip() or pub.get_categoria_display()
        img_sha = (pub.imagem_social_sha256 or "").strip().lower()
        has_img = bool(img_sha and SHA256_HEX_RE.fullmatch(img_sha))

        return {
            "id": str(pub.pk),
            "titulo": pub.titulo,
            "slug": pub.slug,
            "categoria": pub.categoria,
            "categoria_label": pub.get_categoria_display(),
            "selo_editorial": selo,
            "resumo_hero": pub.resumo_hero,
            "conteudo_completo": pub.conteudo_completo,
            "posicao_vitrine": pub.posicao_vitrine,
            "posicao_vitrine_label": pub.get_posicao_vitrine_display(),
            "cta_texto": cta_texto,
            "cta_url": cta_url,
            "utm_campaign": pub.utm_campaign or pub.slug[:60],
            "possui_imagem_social": has_img,
            "imagem_social_sha256": img_sha if has_img else "",
            "imagem_social_mime": pub.imagem_social_mime if has_img else "",
            "imagem_social_alt": pub.imagem_social_alt if has_img else "",
            "imagem_social_url": f"/api/marketing/midia/{img_sha}" if has_img else "",
            "imagem_social_preview_url": (
                f"/api/gestao/marketing/midia/{img_sha}" if has_img else ""
            ),
            "ordem_prioridade": pub.ordem_prioridade,
            "visivel_externamente": pub.visivel_externamente,
            "ocultado_motivo": pub.ocultado_motivo,
            "esta_ativa_agora": pub.esta_ativa_na_vitrine_publica(ref_now),
            "publicar_em_iso": pub.publicar_em.isoformat() if pub.publicar_em else "",
            "data_publicacao_brt": data_pub,
            "hora_publicacao_brt": hora_pub,
            "data_hora_publicacao_brt": dh_pub,
            "expirar_em_iso": pub.expirar_em.isoformat() if pub.expirar_em else "",
            "expirar_data_brt": exp_data,
            "expirar_data_hora_brt": exp_dh,
            "certame_vinculado": cert_info,
        }

    @classmethod
    def serialize_configuracao(cls, cfg: ConfiguracaoInstitucionalMarketing) -> dict:
        compromissos = cfg.compromissos_padrao
        if not isinstance(compromissos, list) or len(compromissos) == 0:
            compromissos = default_compromissos_hero()
        return {
            "nome_fantasia": cfg.nome_fantasia,
            "razao_social": cfg.razao_social,
            "cnpj": cfg.cnpj,
            "cidade_uf": cfg.cidade_uf,
            "email_institucional": cfg.email_institucional,
            "email_suporte_candidato": cfg.email_suporte_candidato,
            "telefone_whatsapp": cfg.telefone_whatsapp,
            "horario_atendimento_brt": cfg.horario_atendimento_brt,
            "hero_tag_padrao": cfg.hero_tag_padrao,
            "hero_titulo_padrao": cfg.hero_titulo_padrao,
            "hero_descricao_padrao": cfg.hero_descricao_padrao,
            "compromissos_padrao": compromissos,
            "seo_titulo": cfg.seo_titulo,
            "seo_descricao": cfg.seo_descricao,
        }

    @classmethod
    def serialize_ferramentas_trafego(cls, cfg: ConfiguracaoInstitucionalMarketing) -> dict:
        return {
            "gtm_container_id": cfg.gtm_container_id,
            "ga4_measurement_id": cfg.ga4_measurement_id,
            "meta_pixel_id": cfg.meta_pixel_id,
            "google_ads_id": cfg.google_ads_id,
            "linkedin_partner_id": cfg.linkedin_partner_id,
            "clarity_project_id": cfg.clarity_project_id,
            "banner_consentimento_ativo": cfg.banner_consentimento_ativo,
            "priorizar_hero_por_uf_visitante": cfg.priorizar_hero_por_uf_visitante,
            "possui_tags_ativas": cfg.possui_tags_externas_configuradas,
        }

    @staticmethod
    def _extract_pub_uf(pub: PublicacaoMarketing) -> str:
        if pub.certame_id and pub.certame.orgao_id:
            return normalize_brazilian_uf(pub.certame.orgao.uf)
        return GeoLocationResolver.infer_territorial_uf_from_slug(pub.slug)

    @classmethod
    def obter_vitrine(
        cls,
        *,
        modo_preview_staff: bool = False,
        uf_visitante: str = "",
    ) -> dict:
        cfg = ConfiguracaoInstitucionalMarketing.obter_vigente()
        now = timezone.now()
        uf_alvo = normalize_brazilian_uf(uf_visitante)
        aplicar_geo_uf = bool(
            not modo_preview_staff
            and cfg.priorizar_hero_por_uf_visitante
            and uf_alvo in UF_NAMES
        )

        if modo_preview_staff:
            all_pubs = list(
                PublicacaoMarketing.objects.select_related("certame", "certame__orgao")
                .filter(archived_at__isnull=True)
                .order_by("ordem_prioridade", "-publicar_em", "-created_at")[:20]
            )
        else:
            all_pubs = list(cls.build_public_active_queryset(now)[:20])

        if aplicar_geo_uf:
            all_pubs.sort(
                key=lambda p: (0 if cls._extract_pub_uf(p) == uf_alvo else 1)
            )

        destaques_explicitos = [
            cls.serialize_publicacao(p, now)
            for p in all_pubs
            if p.posicao_vitrine == PosicaoVitrineMarketing.HERO_DESTAQUE
        ][:4]

        noticias_mural: list[dict] = []
        ids_vistos: set[str] = set()
        for p in all_pubs:
            if p.posicao_vitrine == PosicaoVitrineMarketing.PORTAL_NOTICIAS:
                continue
            pid = str(p.pk)
            if pid not in ids_vistos:
                noticias_mural.append(cls.serialize_publicacao(p, now))
                ids_vistos.add(pid)
            if len(noticias_mural) >= 4:
                break

        # Se não houver destaque exclusivo cadastrado, promove automaticamente as notícias
        # ativas para o palco principal esquerdo do .hero-banner para manter o Hero 100% vivo
        destaques = destaques_explicitos if destaques_explicitos else noticias_mural[:4]

        return {
            "modo_preview": modo_preview_staff,
            "uf_priorizada": uf_alvo if aplicar_geo_uf else "",
            "institucional": cls.serialize_configuracao(cfg),
            "ferramentas_trafego": cls.serialize_ferramentas_trafego(cfg),
            "destaques_hero": destaques,
            "noticias_hero": noticias_mural[:4],
            "total_noticias_ativas": (
                PublicacaoMarketing.objects.filter(archived_at__isnull=True).count()
                if modo_preview_staff
                else cls.build_public_active_queryset(now).count()
            ),
        }


class MarketingAdminService:
    """Operações transacionais auditadas do console `/gestao/marketing`."""

    @staticmethod
    @transaction.atomic
    def atualizar_configuracao(
        *,
        dados: dict,
        actor_id: str,
        actor_role: str,
    ) -> ConfiguracaoInstitucionalMarketing:
        cfg = ConfiguracaoInstitucionalMarketing.obter_vigente()
        locked = ConfiguracaoInstitucionalMarketing.objects.select_for_update().get(pk=cfg.pk)

        gtm_id = _validate_optional_tag_id(
            dados.get("gtm_container_id", ""),
            "Google Tag Manager ID",
            required_prefix="GTM-",
        )
        ga4_id = _validate_optional_tag_id(
            dados.get("ga4_measurement_id", ""),
            "Google Analytics 4 ID",
            required_prefix="G-",
        )
        gads_id = _validate_optional_tag_id(
            dados.get("google_ads_id", ""),
            "Google Ads ID",
            required_prefix="AW-",
        )
        pixel_id = _validate_optional_tag_id(
            dados.get("meta_pixel_id", ""),
            "Meta Pixel ID",
        )
        linkedin_id = _validate_optional_tag_id(
            dados.get("linkedin_partner_id", ""),
            "LinkedIn Insight Partner ID",
        )
        clarity_id = _validate_optional_tag_id(
            dados.get("clarity_project_id", ""),
            "Microsoft Clarity Project ID",
        )

        nome_fantasia = (dados.get("nome_fantasia") or "").strip()
        hero_titulo = (dados.get("hero_titulo_padrao") or "").strip()
        if len(nome_fantasia) < 2:
            raise ValidationError("Informe o Nome Fantasia oficial da empresa.")
        if len(hero_titulo) < 12:
            raise ValidationError(
                "O título institucional padrão do Hero deve ter pelo menos 12 caracteres."
            )

        locked.nome_fantasia = nome_fantasia
        locked.razao_social = (dados.get("razao_social") or locked.razao_social).strip()
        locked.cnpj = (dados.get("cnpj") or "").strip()
        locked.cidade_uf = (dados.get("cidade_uf") or "").strip()
        locked.email_institucional = (dados.get("email_institucional") or "").strip().lower()
        locked.email_suporte_candidato = (
            (dados.get("email_suporte_candidato") or "").strip().lower()
        )
        locked.telefone_whatsapp = (dados.get("telefone_whatsapp") or "").strip()
        locked.horario_atendimento_brt = (
            dados.get("horario_atendimento_brt") or locked.horario_atendimento_brt
        ).strip()
        locked.hero_tag_padrao = (dados.get("hero_tag_padrao") or locked.hero_tag_padrao).strip()
        locked.hero_titulo_padrao = hero_titulo
        locked.hero_descricao_padrao = (
            dados.get("hero_descricao_padrao") or locked.hero_descricao_padrao
        ).strip()
        locked.seo_titulo = (dados.get("seo_titulo") or locked.seo_titulo).strip()
        locked.seo_descricao = (dados.get("seo_descricao") or locked.seo_descricao).strip()

        raw_comp = dados.get("compromissos_padrao")
        if isinstance(raw_comp, list) and len(raw_comp) > 0:
            cleaned_comp = []
            for item in raw_comp[:4]:
                if isinstance(item, dict):
                    t = str(item.get("titulo") or "").strip()
                    d = str(item.get("descricao") or "").strip()
                    if t and d:
                        cleaned_comp.append({"titulo": t[:120], "descricao": d[:320]})
            if cleaned_comp:
                locked.compromissos_padrao = cleaned_comp

        locked.gtm_container_id = gtm_id
        locked.ga4_measurement_id = ga4_id
        locked.meta_pixel_id = pixel_id
        locked.google_ads_id = gads_id
        locked.linkedin_partner_id = linkedin_id
        locked.clarity_project_id = clarity_id
        if "banner_consentimento_ativo" in dados:
            locked.banner_consentimento_ativo = bool(dados["banner_consentimento_ativo"])
        if "priorizar_hero_por_uf_visitante" in dados:
            locked.priorizar_hero_por_uf_visitante = bool(
                dados["priorizar_hero_por_uf_visitante"]
            )
        locked.atualizado_por_id = actor_id
        locked.save()

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="MARKETING_CONFIG_UPDATED",
            entity_type="ConfiguracaoInstitucionalMarketing",
            entity_id=str(locked.pk),
            diff_payload={
                "nome_fantasia": locked.nome_fantasia,
                "gtm_ativo": bool(locked.gtm_container_id),
                "ga4_ativo": bool(locked.ga4_measurement_id),
                "meta_pixel_ativo": bool(locked.meta_pixel_id),
                "banner_consentimento_ativo": locked.banner_consentimento_ativo,
                "priorizar_hero_por_uf_visitante": locked.priorizar_hero_por_uf_visitante,
            },
        )
        return locked

    @staticmethod
    def _parse_optional_brt_datetime(raw_iso: str) -> datetime | None:
        cleaned = (raw_iso or "").strip()
        if not cleaned:
            return None
        parsed = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
        if timezone.is_naive(parsed):
            return parsed.replace(tzinfo=OFFICIAL_TZ)
        return parsed.astimezone(OFFICIAL_TZ)

    @classmethod
    @transaction.atomic
    def salvar_publicacao(
        cls,
        *,
        dados: dict,
        actor_id: str,
        actor_role: str,
        pub_id: str | None = None,
    ) -> PublicacaoMarketing:
        titulo = (dados.get("titulo") or "").strip()
        resumo = (dados.get("resumo_hero") or "").strip()
        conteudo = (dados.get("conteudo_completo") or "").strip()
        if len(titulo) < 8:
            raise ValidationError("O título da notícia/campanha deve ter ao menos 8 caracteres.")
        if len(resumo) < 15:
            raise ValidationError(
                "O resumo exibido no Hero deve possuir pelo menos 15 caracteres."
            )
        if len(conteudo) < 20:
            raise ValidationError(
                "O conteúdo completo da publicação deve possuir ao menos 20 caracteres."
            )

        categoria = (dados.get("categoria") or CategoriaPublicacaoMarketing.COMUNICADO_OFICIAL)
        if categoria not in CategoriaPublicacaoMarketing.values:
            categoria = CategoriaPublicacaoMarketing.COMUNICADO_OFICIAL

        posicao = (dados.get("posicao_vitrine") or PosicaoVitrineMarketing.HERO_NOTICIA)
        if posicao not in PosicaoVitrineMarketing.values:
            posicao = PosicaoVitrineMarketing.HERO_NOTICIA

        certame_obj = None
        cert_cod = (dados.get("certame_codigo") or "").strip()
        if cert_cod:
            certame_obj = Certame.objects.filter(
                codigo=cert_cod,
                archived_at__isnull=True,
            ).first()
            if certame_obj is None:
                raise ValidationError(f"Edital '{cert_cod}' não encontrado.")

        pub_em = cls._parse_optional_brt_datetime(dados.get("publicar_em", "")) or timezone.now()
        exp_em = cls._parse_optional_brt_datetime(dados.get("expirar_em", ""))
        if exp_em is not None and exp_em <= pub_em:
            raise ValidationError(
                "A data/hora de expiração deve ser posterior à data/hora de publicação."
            )

        cta_url = (dados.get("cta_url") or "").strip()
        if cta_url and not (cta_url.startswith("/") or cta_url.startswith("https://")):
            raise ValidationError(
                "O link do botão (CTA) deve ser uma rota interna iniciada por '/' ou 'https://'."
            )

        prioridade = max(1, min(999, int(dados.get("ordem_prioridade") or 10)))
        visivel = bool(dados.get("visivel_externamente", True))

        if pub_id:
            pub = PublicacaoMarketing.objects.select_for_update().get(
                pk=pub_id,
                archived_at__isnull=True,
            )
            action_verb = "MARKETING_PUBLICACAO_UPDATED"
        else:
            pub = PublicacaoMarketing(
                slug=PublicacaoMarketing.gerar_slug_unico(titulo),
                criado_por_id=actor_id,
            )
            action_verb = "MARKETING_PUBLICACAO_CREATED"

        pub.titulo = titulo
        pub.categoria = categoria
        pub.selo_editorial = (dados.get("selo_editorial") or "").strip()[:90]
        pub.resumo_hero = resumo[:360]
        pub.conteudo_completo = conteudo
        pub.posicao_vitrine = posicao
        pub.certame = certame_obj
        pub.cta_texto = (dados.get("cta_texto") or "").strip()[:70]
        pub.cta_url = cta_url[:255]
        pub.utm_campaign = (dados.get("utm_campaign") or "").strip()[:80]
        pub.ordem_prioridade = prioridade
        pub.visivel_externamente = visivel
        pub.publicar_em = pub_em
        pub.expirar_em = exp_em
        pub.atualizado_por_id = actor_id

        remover_img = bool(dados.get("remover_imagem_social", False))
        img_sha_in = (dados.get("imagem_social_sha256") or "").strip().lower()
        img_alt_in = (dados.get("imagem_social_alt") or "").strip()[:180]

        if remover_img:
            pub.imagem_social_key = ""
            pub.imagem_social_sha256 = ""
            pub.imagem_social_mime = ""
            pub.imagem_social_alt = ""
        elif img_sha_in:
            if not SHA256_HEX_RE.fullmatch(img_sha_in):
                raise ValidationError("Identificador SHA-256 da imagem social inválido.")
            if img_sha_in != pub.imagem_social_sha256:
                found = MarketingSocialImageStorage.read_social_image(sha256_hex=img_sha_in)
                if found is None:
                    raise ValidationError(
                        "Imagem social não localizada no repositório. Envie o arquivo novamente."
                    )
                _, found_mime, found_ext = found
                pub.imagem_social_sha256 = img_sha_in
                pub.imagem_social_mime = found_mime
                pub.imagem_social_key = MarketingSocialImageStorage.social_image_key(
                    img_sha_in,
                    found_ext,
                )
            pub.imagem_social_alt = img_alt_in
        elif pub.imagem_social_sha256 and "imagem_social_alt" in dados:
            pub.imagem_social_alt = img_alt_in

        pub.save()

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action=action_verb,
            entity_type="PublicacaoMarketing",
            entity_id=str(pub.pk),
            diff_payload={
                "slug": pub.slug,
                "titulo": pub.titulo,
                "posicao_vitrine": pub.posicao_vitrine,
                "visivel_externamente": pub.visivel_externamente,
                "certame_codigo": certame_obj.codigo if certame_obj else "",
                "imagem_social_sha256": pub.imagem_social_sha256,
                "remover_imagem_social": remover_img,
            },
        )
        return pub

    @staticmethod
    @transaction.atomic
    def registrar_upload_imagem_social(
        *,
        raw_bytes: bytes,
        actor_id: str,
        actor_role: str,
    ) -> dict:
        res = MarketingSocialImageStorage.save_social_image(raw_bytes)
        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="MARKETING_SOCIAL_IMAGE_UPLOADED",
            entity_type="MarketingSocialImage",
            entity_id=res.sha256[:32],
            diff_payload={
                "sha256": res.sha256,
                "mime": res.mime,
                "size_bytes": res.size_bytes,
                "storage_key": res.storage_key,
            },
        )
        return {
            "ok": True,
            "sha256": res.sha256,
            "mime": res.mime,
            "size_bytes": res.size_bytes,
            "imagem_social_url": f"/api/marketing/midia/{res.sha256}",
            "imagem_social_preview_url": f"/api/gestao/marketing/midia/{res.sha256}",
        }

    @staticmethod
    @transaction.atomic
    def arquivar_publicacao(
        *,
        pub: PublicacaoMarketing,
        motivo: str,
        actor_id: str,
        actor_role: str,
    ) -> None:
        motivo_limpo = (motivo or "").strip()
        if len(motivo_limpo) < 6:
            raise ValidationError(
                "Informe o motivo do arquivamento com pelo menos 6 caracteres."
            )
        locked = PublicacaoMarketing.objects.select_for_update().get(pk=pub.pk)
        locked.visivel_externamente = False
        locked.ocultado_motivo = motivo_limpo
        locked.archived_at = timezone.now()
        locked.atualizado_por_id = actor_id
        locked.save(
            update_fields=[
                "visivel_externamente",
                "ocultado_motivo",
                "archived_at",
                "atualizado_por_id",
                "updated_at",
            ]
        )
        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="MARKETING_PUBLICACAO_ARCHIVED",
            entity_type="PublicacaoMarketing",
            entity_id=str(locked.pk),
            diff_payload={
                "slug": locked.slug,
                "titulo": locked.titulo,
                "motivo": motivo_limpo,
            },
        )

    @staticmethod
    def consolidar_trafego_ultimos_dias(dias: int = 30) -> dict:
        hoje_brt = timezone.localdate()
        inicio = hoje_brt - timedelta(days=max(1, dias - 1))
        qs = MetricaTrafegoDiaria.objects.filter(data_brt__gte=inicio)

        por_evento_map: dict[str, int] = {code: 0 for code, _ in TipoEventoTrafego.choices}
        for row in qs.values("tipo_evento").annotate(total=Sum("contagem")):
            por_evento_map[row["tipo_evento"]] = int(row["total"] or 0)

        canais = [
            {
                "utm_source": r["utm_source"],
                "utm_medium": r["utm_medium"],
                "eventos": int(r["total"] or 0),
            }
            for r in (
                qs.values("utm_source", "utm_medium")
                .annotate(total=Sum("contagem"))
                .order_by("-total")[:12]
            )
        ]

        campanhas = [
            {
                "utm_campaign": r["utm_campaign"],
                "utm_source": r["utm_source"],
                "eventos": int(r["total"] or 0),
            }
            for r in (
                qs.values("utm_campaign", "utm_source")
                .annotate(total=Sum("contagem"))
                .order_by("-total")[:12]
            )
        ]

        disp_map = {"mobile": 0, "desktop": 0}
        for r in qs.values("dispositivo").annotate(total=Sum("contagem")):
            key = "mobile" if r["dispositivo"] == "mobile" else "desktop"
            disp_map[key] += int(r["total"] or 0)

        return {
            "janela_dias": dias,
            "visitas_vitrine": por_evento_map.get(TipoEventoTrafego.VISITA_VITRINE, 0),
            "cliques_hero": por_evento_map.get(TipoEventoTrafego.CLIQUE_DESTAQUE_HERO, 0),
            "leituras_noticias": por_evento_map.get(TipoEventoTrafego.LEITURA_NOTICIA, 0),
            "leituras_editais": por_evento_map.get(TipoEventoTrafego.LEITURA_EDITAL, 0),
            "downloads_pdf_edital": por_evento_map.get(
                TipoEventoTrafego.DOWNLOAD_PDF_EDITAL, 0
            ),
            "leituras_engajadas_30s": por_evento_map.get(
                TipoEventoTrafego.LEITURA_ENGAJADA_30S, 0
            ),
            "inicios_inscricao": por_evento_map.get(TipoEventoTrafego.INICIO_INSCRICAO, 0),
            "solicitacoes_b2g": por_evento_map.get(TipoEventoTrafego.SOLICITACAO_ORGAO_B2G, 0),
            "canais_origem": canais,
            "campanhas_utm": campanhas,
            "dispositivos": disp_map,
        }

    @staticmethod
    @transaction.atomic
    def registrar_solicitacao_proposta_b2g(dados: dict) -> SolicitacaoPropostaOrgao:
        orgao = (dados.get("orgao_nome") or "").strip()
        mun = (dados.get("municipio_uf") or "").strip()
        contato = (dados.get("nome_contato") or "").strip()
        email = (dados.get("email_institucional") or "").strip().lower()
        tel = (dados.get("telefone") or "").strip()
        escopo = (dados.get("escopo_demanda") or "").strip()

        if len(orgao) < 4:
            raise ValidationError("Informe o nome do Órgão Público solicitante.")
        if len(mun) < 3:
            raise ValidationError("Informe o Município e UF do órgão.")
        if len(contato) < 4:
            raise ValidationError("Informe o nome do responsável para retorno.")
        if "@" not in email or "." not in email.split("@")[-1]:
            raise ValidationError("Informe um e-mail institucional ou corporativo válido.")
        if len(tel) < 8:
            raise ValidationError("Informe um telefone ou WhatsApp válido com DDD.")
        if len(escopo) < 12:
            raise ValidationError(
                "Descreva brevemente a demanda (concurso ou processo seletivo estimado)."
            )

        ano = timezone.localdate().year
        protocolo = f"B2G-{ano}-{uuid.uuid4().hex[:8].upper()}"
        utm_src = (dados.get("utm_source") or "direto").strip()[:64] or "direto"
        utm_cmp = (dados.get("utm_campaign") or "institucional").strip()[:80] or "institucional"

        sol = SolicitacaoPropostaOrgao.objects.create(
            protocolo=protocolo,
            orgao_nome=orgao[:180],
            municipio_uf=mun[:100],
            nome_contato=contato[:140],
            cargo_contato=(dados.get("cargo_contato") or "").strip()[:100],
            email_institucional=email,
            telefone=tel[:40],
            escopo_demanda=escopo,
            utm_source=utm_src,
            utm_campaign=utm_cmp,
        )

        MetricaTrafegoDiaria.registrar_evento_agregado(
            data_brt=timezone.localdate(),
            tipo_evento=TipoEventoTrafego.SOLICITACAO_ORGAO_B2G,
            utm_source=utm_src,
            utm_campaign=utm_cmp,
        )

        AuditLogEntry.objects.create(
            actor_id="system:portal_institucional",
            actor_role="PUBLIC_PORTAL",
            action="B2G_PROPOSAL_REQUESTED",
            entity_type="SolicitacaoPropostaOrgao",
            entity_id=str(sol.pk),
            diff_payload={
                "protocolo": sol.protocolo,
                "orgao_nome": sol.orgao_nome,
                "municipio_uf": sol.municipio_uf,
                "utm_source": sol.utm_source,
            },
        )
        return sol

    @staticmethod
    @transaction.atomic
    def atualizar_status_solicitacao_b2g(
        *,
        sol: SolicitacaoPropostaOrgao,
        novo_status: str,
        observacao_interna: str,
        actor_id: str,
        actor_role: str,
    ) -> SolicitacaoPropostaOrgao:
        if novo_status not in StatusSolicitacaoOrgao.values:
            raise ValidationError("Status de atendimento B2G inválido.")
        locked = SolicitacaoPropostaOrgao.objects.select_for_update().get(pk=sol.pk)
        old_st = locked.status
        locked.status = novo_status
        locked.observacao_interna = (observacao_interna or "").strip()
        locked.atendido_por_id = actor_id
        if novo_status == StatusSolicitacaoOrgao.ARQUIVADA and locked.archived_at is None:
            locked.archived_at = timezone.now()
        locked.save()

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="B2G_PROPOSAL_STATUS_CHANGED",
            entity_type="SolicitacaoPropostaOrgao",
            entity_id=str(locked.pk),
            diff_payload={
                "protocolo": locked.protocolo,
                "previous_status": old_st,
                "new_status": novo_status,
            },
        )
        return locked


ROTA_GRUPO_LABELS: dict[str, str] = {
    "home": "Página Inicial (/)",
    "editais_lista": "Lista de Editais (/editais)",
    "edital_detalhe": "Detalhe do Edital (/editais/[slug])",
    "noticias_lista": "Portal de Notícias (/noticias)",
    "noticia_detalhe": "Leitura de Notícia (/noticias/[slug])",
}


class PerformanceInsightEngine:
    """Consolida estatísticas LGPD, perfil de usuários e diagnósticos de performance Web Vitals."""

    @classmethod
    def consolidar_painel(cls, *, dias: int = 30) -> dict:
        janela = max(1, min(180, int(dias or 30)))
        hoje_brt = timezone.localdate()
        inicio = hoje_brt - timedelta(days=max(0, janela - 1))

        consent_info = cls._consolidar_consentimento(inicio)
        funil = MarketingAdminService.consolidar_trafego_ultimos_dias(janela)
        perfil = cls._consolidar_perfil_usuarios(inicio, funil)
        perf = cls._consolidar_performance_rotas(inicio)
        geo = cls._consolidar_geolocalizacao(inicio)
        recomendacoes = cls._gerar_recomendacoes(
            consent=consent_info,
            perfil=perfil,
            perf=perf,
            funil=funil,
            geo=geo,
        )

        return {
            "janela_dias": janela,
            "consentimento_lgpd": consent_info,
            "perfil_usuarios": perfil,
            "performance_sistema": perf,
            "geolocalizacao": geo,
            "funil_jornada": funil,
            "recomendacoes_otimizacao": recomendacoes,
        }

    @staticmethod
    def _consolidar_consentimento(inicio) -> dict:
        qs = MetricaConsentimentoDiaria.objects.filter(data_brt__gte=inicio)
        mapa = {code: 0 for code, _ in TipoDecisaoConsentimentoLgpd.choices}
        for row in qs.values("decisao").annotate(total=Sum("contagem")):
            mapa[row["decisao"]] = int(row["total"] or 0)

        aceite_total = mapa[TipoDecisaoConsentimentoLgpd.ACEITE_COMPLETO]
        pers_stats = mapa[TipoDecisaoConsentimentoLgpd.PERSONALIZADO_ESTATISTICAS]
        essenciais = mapa[TipoDecisaoConsentimentoLgpd.APENAS_ESSENCIAIS]
        revogacoes = mapa[TipoDecisaoConsentimentoLgpd.REVOGACAO_PREFERENCIAS]
        base_decisoes = aceite_total + pers_stats + essenciais
        com_estatisticas = aceite_total + pers_stats
        taxa_stats = (
            round((com_estatisticas / base_decisoes) * 100, 1) if base_decisoes > 0 else 0.0
        )

        return {
            "aceite_completo": aceite_total,
            "personalizado_estatisticas": pers_stats,
            "apenas_essenciais": essenciais,
            "revogacoes_ou_alteracoes": revogacoes,
            "total_decisoes": base_decisoes,
            "taxa_adesao_estatisticas_pct": taxa_stats,
        }

    @staticmethod
    def _consolidar_perfil_usuarios(inicio, funil: dict) -> dict:
        qs = MetricaPerfilAcessoDiaria.objects.filter(data_brt__gte=inicio)

        disp_counts = {"mobile": 0, "tablet": 0, "desktop": 0}
        for r in qs.values("dispositivo").annotate(total=Sum("contagem")):
            d = r["dispositivo"] if r["dispositivo"] in disp_counts else "desktop"
            disp_counts[d] += int(r["total"] or 0)

        total_disp = sum(disp_counts.values())
        if total_disp == 0:
            # Usa a base First-Party de tráfego como referência inicial caso RUM ainda seja zero
            disp_counts["mobile"] = int(funil["dispositivos"].get("mobile", 0))
            disp_counts["desktop"] = int(funil["dispositivos"].get("desktop", 0))
            total_disp = sum(disp_counts.values())

        mobile_pct = (
            round(((disp_counts["mobile"] + disp_counts["tablet"]) / total_disp) * 100, 1)
            if total_disp > 0
            else 0.0
        )

        conn_counts = {
            "rapida_wifi_4g": 0,
            "movel_lenta_3g_2g": 0,
            "nao_informada": 0,
        }
        for r in qs.values("tipo_conexao").annotate(total=Sum("contagem")):
            ck = r["tipo_conexao"] if r["tipo_conexao"] in conn_counts else "nao_informada"
            conn_counts[ck] += int(r["total"] or 0)
        conn_medidas = conn_counts["rapida_wifi_4g"] + conn_counts["movel_lenta_3g_2g"]
        lenta_pct = (
            round((conn_counts["movel_lenta_3g_2g"] / conn_medidas) * 100, 1)
            if conn_medidas > 0
            else 0.0
        )

        turnos_raw = {code: 0 for code, _ in FaixaHorariaBrt.choices}
        for r in qs.values("faixa_horaria_brt").annotate(total=Sum("contagem")):
            fk = r["faixa_horaria_brt"]
            if fk in turnos_raw:
                turnos_raw[fk] += int(r["total"] or 0)

        total_turnos = sum(turnos_raw.values())
        horarios_pico = []
        turno_lider_label = "Sem dados no período"
        maior_turno_qtd = 0
        for code, label in FaixaHorariaBrt.choices:
            qtd = turnos_raw[code]
            pct = round((qtd / total_turnos) * 100, 1) if total_turnos > 0 else 0.0
            horarios_pico.append(
                {
                    "codigo": code,
                    "label": str(label),
                    "acessos": qtd,
                    "percentual": pct,
                }
            )
            if qtd > maior_turno_qtd:
                maior_turno_qtd = qtd
                turno_lider_label = str(label)

        rotas_list = []
        total_rotas_sum = 0
        rotas_rows = list(
            qs.values("rota_grupo").annotate(total=Sum("contagem")).order_by("-total")
        )
        for r in rotas_rows:
            total_rotas_sum += int(r["total"] or 0)
        for r in rotas_rows:
            rg = r["rota_grupo"]
            qtd = int(r["total"] or 0)
            rotas_list.append(
                {
                    "rota_grupo": rg,
                    "rota_label": ROTA_GRUPO_LABELS.get(rg, rg),
                    "acessos": qtd,
                    "percentual": (
                        round((qtd / total_rotas_sum) * 100, 1) if total_rotas_sum > 0 else 0.0
                    ),
                }
            )

        return {
            "dispositivos": {
                "mobile": disp_counts["mobile"],
                "tablet": disp_counts["tablet"],
                "desktop": disp_counts["desktop"],
                "total": total_disp,
                "mobile_pct": mobile_pct,
            },
            "conexoes": {
                **conn_counts,
                "movel_lenta_pct": lenta_pct,
            },
            "horarios_pico_brt": horarios_pico,
            "turno_lider": turno_lider_label,
            "paginas_mais_acessadas": rotas_list,
        }

    @staticmethod
    def _classificar_saude_performance(avg_ttfb: int, avg_lcp: int) -> str:
        if avg_lcp == 0 and avg_ttfb == 0:
            return "EXCELENTE"
        if avg_lcp > 4000 or avg_ttfb > 1400:
            return "OTIMIZAR"
        if avg_lcp > 2500 or avg_ttfb > 800:
            return "ATENCAO"
        return "EXCELENTE"

    @classmethod
    def _consolidar_performance_rotas(cls, inicio) -> dict:
        qs = MetricaPerformanceRotaDiaria.objects.filter(data_brt__gte=inicio)
        agg_global = qs.aggregate(
            amostras=Sum("amostras"),
            ttfb=Sum("soma_ttfb_ms"),
            lcp=Sum("soma_lcp_ms"),
            dom=Sum("soma_dom_interactive_ms"),
            rapidos=Sum("rapidos_count"),
            moderados=Sum("moderados_count"),
            lentos=Sum("lentos_count"),
        )
        tot_amostras = int(agg_global["amostras"] or 0)
        avg_ttfb_global = (
            round(int(agg_global["ttfb"] or 0) / tot_amostras) if tot_amostras > 0 else 0
        )
        avg_lcp_global = (
            round(int(agg_global["lcp"] or 0) / tot_amostras) if tot_amostras > 0 else 0
        )
        avg_dom_global = (
            round(int(agg_global["dom"] or 0) / tot_amostras) if tot_amostras > 0 else 0
        )
        rapidos_global = int(agg_global["rapidos"] or 0)
        indice_rapidez = (
            round((rapidos_global / tot_amostras) * 100, 1) if tot_amostras > 0 else 100.0
        )

        por_rota = []
        grouped = (
            qs.values("rota_grupo", "dispositivo")
            .annotate(
                amostras=Sum("amostras"),
                ttfb=Sum("soma_ttfb_ms"),
                lcp=Sum("soma_lcp_ms"),
                dom=Sum("soma_dom_interactive_ms"),
                rapidos=Sum("rapidos_count"),
                lentos=Sum("lentos_count"),
            )
            .order_by("rota_grupo", "dispositivo")
        )
        for row in grouped:
            am = int(row["amostras"] or 0)
            if am <= 0:
                continue
            r_ttfb = round(int(row["ttfb"] or 0) / am)
            r_lcp = round(int(row["lcp"] or 0) / am)
            r_dom = round(int(row["dom"] or 0) / am)
            r_rap_pct = round((int(row["rapidos"] or 0) / am) * 100, 1)
            rg = row["rota_grupo"]
            por_rota.append(
                {
                    "rota_grupo": rg,
                    "rota_label": ROTA_GRUPO_LABELS.get(rg, rg),
                    "dispositivo": row["dispositivo"],
                    "amostras": am,
                    "avg_ttfb_ms": r_ttfb,
                    "avg_lcp_ms": r_lcp,
                    "avg_dom_interactive_ms": r_dom,
                    "rapidos_pct": r_rap_pct,
                    "lentos_count": int(row["lentos"] or 0),
                    "status_saude": cls._classificar_saude_performance(r_ttfb, r_lcp),
                }
            )

        return {
            "total_amostras": tot_amostras,
            "avg_ttfb_ms": avg_ttfb_global,
            "avg_lcp_ms": avg_lcp_global,
            "avg_dom_interactive_ms": avg_dom_global,
            "indice_rapidez_pct": indice_rapidez,
            "status_geral": cls._classificar_saude_performance(
                avg_ttfb_global, avg_lcp_global
            ),
            "por_rota": por_rota,
        }

    @staticmethod
    def _consolidar_geolocalizacao(inicio) -> dict:
        qs = MetricaGeograficaDiaria.objects.filter(data_brt__gte=inicio)
        total_eventos = int(qs.aggregate(t=Sum("contagem"))["t"] or 0)

        # 1. Ranking por Estado (UF de conexão)
        uf_rows = list(
            qs.values("uf_origem", "macro_regiao")
            .annotate(
                acessos=Sum("contagem"),
                leituras_editais=Sum(
                    "contagem",
                    filter=Q(tipo_evento=TipoEventoTrafego.LEITURA_EDITAL),
                ),
            )
            .order_by("-acessos")
        )

        por_uf_origem = []
        ufs_br_vistas: set[str] = set()
        uf_lider = "Sem UF identificada"
        macro_lider = "Sem dados no período"

        for r in uf_rows:
            uf_code = r["uf_origem"]
            qtd = int(r["acessos"] or 0)
            if qtd <= 0:
                continue
            pct = round((qtd / total_eventos) * 100, 1) if total_eventos > 0 else 0.0
            uf_nome = (
                UF_NAMES.get(uf_code)
                or ("Exterior" if uf_code == "EXTERIOR" else "Origem não identificada")
            )
            macro_lbl = MACRO_REGIAO_LABELS.get(r["macro_regiao"], "Origem não identificada")

            if uf_code in UF_NAMES:
                ufs_br_vistas.add(uf_code)
                if uf_lider == "Sem UF identificada":
                    uf_lider = f"{uf_code} ({uf_nome})"
                    macro_lider = macro_lbl

            por_uf_origem.append(
                {
                    "uf": uf_code,
                    "uf_nome": uf_nome,
                    "macro_regiao_label": macro_lbl,
                    "acessos": qtd,
                    "leituras_editais": int(r["leituras_editais"] or 0),
                    "percentual": pct,
                }
            )

        # 2. Municípios-Polo com proteção estrita de k-Anonimato (k >= 5)
        city_rows = list(
            qs.exclude(cidade_polo="")
            .exclude(uf_origem__in=["NAO_IDENTIFICADA", "EXTERIOR"])
            .values("uf_origem", "cidade_polo")
            .annotate(acessos=Sum("contagem"))
            .order_by("-acessos")
        )
        cidades_polo = []
        agrupados_por_uf: dict[str, int] = {}
        total_com_cidade = sum(int(r["acessos"] or 0) for r in city_rows)

        for r in city_rows:
            uf_c = r["uf_origem"]
            qtd_c = int(r["acessos"] or 0)
            if qtd_c >= MIN_CITY_K_ANONYMITY:
                cidades_polo.append(
                    {
                        "uf": uf_c,
                        "cidade_label": f"{r['cidade_polo']} / {uf_c}",
                        "acessos": qtd_c,
                        "percentual": (
                            round((qtd_c / total_com_cidade) * 100, 1)
                            if total_com_cidade > 0
                            else 0.0
                        ),
                        "agrupado_k_anonimato": False,
                    }
                )
            elif qtd_c > 0:
                agrupados_por_uf[uf_c] = agrupados_por_uf.get(uf_c, 0) + qtd_c

        for uf_c, soma_pequenas in sorted(
            agrupados_por_uf.items(), key=lambda x: x[1], reverse=True
        ):
            cidades_polo.append(
                {
                    "uf": uf_c,
                    "cidade_label": f"Demais localidades — {uf_c} (k-anonimato < 5)",
                    "acessos": soma_pequenas,
                    "percentual": (
                        round((soma_pequenas / total_com_cidade) * 100, 1)
                        if total_com_cidade > 0
                        else 0.0
                    ),
                    "agrupado_k_anonimato": True,
                }
            )

        # 3. Afinidade Territorial Real (UF do Edital/Notícia consultado — imune ao CGNAT 4G)
        aff_rows = list(
            qs.exclude(uf_interesse_certame="")
            .values("uf_interesse_certame")
            .annotate(interacoes=Sum("contagem"))
            .order_by("-interacoes")
        )
        tot_aff = sum(int(r["interacoes"] or 0) for r in aff_rows)
        afinidade_ufs = []
        uf_maior_interesse = "—"
        for idx, r in enumerate(aff_rows):
            uf_i = r["uf_interesse_certame"]
            qtd_i = int(r["interacoes"] or 0)
            if idx == 0 and uf_i in UF_NAMES:
                uf_maior_interesse = f"{uf_i} ({UF_NAMES[uf_i]})"
            afinidade_ufs.append(
                {
                    "uf": uf_i,
                    "uf_nome": UF_NAMES.get(uf_i, uf_i),
                    "interacoes": qtd_i,
                    "percentual": round((qtd_i / tot_aff) * 100, 1) if tot_aff > 0 else 0.0,
                }
            )

        # 4. Cruzamento UF × Campanha UTM / Canal para Mídia Paga
        camp_uf_rows = list(
            qs.exclude(uf_origem="NAO_IDENTIFICADA")
            .values("uf_origem", "utm_campaign", "utm_source")
            .annotate(interacoes=Sum("contagem"))
            .order_by("-interacoes")[:15]
        )
        campanhas_por_uf = [
            {
                "uf": r["uf_origem"],
                "utm_campaign": r["utm_campaign"],
                "utm_source": r["utm_source"],
                "interacoes": int(r["interacoes"] or 0),
            }
            for r in camp_uf_rows
        ]

        return {
            "k_anonimato_minimo": MIN_CITY_K_ANONYMITY,
            "total_eventos_geograficos": total_eventos,
            "ufs_alcancadas_count": len(ufs_br_vistas),
            "uf_lider": uf_lider,
            "macro_regiao_lider": macro_lider,
            "uf_maior_interesse_certame": uf_maior_interesse,
            "por_uf_origem": por_uf_origem[:15],
            "cidades_polo": cidades_polo[:15],
            "afinidade_por_uf_certame": afinidade_ufs[:12],
            "campanhas_por_uf": campanhas_por_uf,
        }

    @staticmethod
    def _gerar_recomendacoes(
        *,
        consent: dict,
        perfil: dict,
        perf: dict,
        funil: dict,
        geo: dict,
    ) -> list[dict]:
        recs: list[dict] = []

        # 1. Diagnóstico de velocidade de servidor/renderização por rota
        rotas_lentas = [
            r for r in perf["por_rota"] if r["status_saude"] in {"OTIMIZAR", "ATENCAO"}
        ]
        if rotas_lentas:
            pior = max(rotas_lentas, key=lambda x: x["avg_lcp_ms"])
            recs.append(
                {
                    "prioridade": "ALTA",
                    "area": "Velocidade de Página (Web Vitals)",
                    "titulo": (
                        f"Atenção ao tempo de carregamento em {pior['rota_label']} "
                        f"({pior['dispositivo']}): LCP médio de {pior['avg_lcp_ms']} ms"
                    ),
                    "acao_recomendada": (
                        "Utilize imagens sociais em formato WebP otimizado (até 200 KB) e "
                        "mantenha resumos objetivos para acelerar a pintura inicial no celular."
                    ),
                }
            )
        elif perf["total_amostras"] > 0:
            recs.append(
                {
                    "prioridade": "OK",
                    "area": "Velocidade de Página (Web Vitals)",
                    "titulo": (
                        f"Performance saudável: {perf['indice_rapidez_pct']}% dos acessos "
                        f"carregam abaixo de 2.5s (TTFB médio {perf['avg_ttfb_ms']} ms)"
                    ),
                    "acao_recomendada": (
                        "A arquitetura SSR + cache de mídia está respondendo dentro da meta "
                        "Google Core Web Vitals para picos de certame."
                    ),
                }
            )

        # 2. Diagnóstico de predominância Mobile & Qualidade de Rede 3G/4G
        mob_pct = perfil["dispositivos"]["mobile_pct"]
        if perfil["dispositivos"]["total"] > 0 and mob_pct >= 55.0:
            recs.append(
                {
                    "prioridade": "ESTRATEGICA",
                    "area": "Experiência Mobile & Redes Móveis",
                    "titulo": (
                        f"{mob_pct}% dos usuários acessam via dispositivos móveis "
                        "(smartphones e tablets)"
                    ),
                    "acao_recomendada": (
                        "Ao criar notícias no Marketing, utilize sempre o botão 'Pré-visualizar' "
                        "no modo 'Celular (390px)' para garantir manchetes diretas e leitura "
                        "imediata na primeira tela."
                    ),
                }
            )

        if perfil["conexoes"]["movel_lenta_pct"] >= 15.0:
            recs.append(
                {
                    "prioridade": "ALTA",
                    "area": "Conectividade Regional (3G / Rede Lenta)",
                    "titulo": (
                        f"{perfil['conexoes']['movel_lenta_pct']}% dos acessos medidos vêm "
                        "de conexões móveis lentas (2G/3G)"
                    ),
                    "acao_recomendada": (
                        "Priorize PDFs de editais linearizados/compactos e evite artes pesadas "
                        "para impedir desistências durante o download no interior."
                    ),
                }
            )

        # 3. Janela ideal de publicação e manutenção por Turno BRT
        if perfil["turno_lider"] != "Sem dados no período":
            recs.append(
                {
                    "prioridade": "OPERACIONAL",
                    "area": "Planejamento de Horário de Pico (BRT)",
                    "titulo": f"Turno de maior audiência dos candidatos: {perfil['turno_lider']}",
                    "acao_recomendada": (
                        "Programe comunicados e campanhas UTM pouco antes desse turno para maior "
                        "alcance e agende atualizações de servidor/deploy na madrugada (00h–06h)."
                    ),
                }
            )

        # 4. Conversão do Funil Público (Leitura de Edital -> Inscrição)
        leituras_ed = int(funil.get("leituras_editais", 0))
        inicios_insc = int(funil.get("inicios_inscricao", 0))
        if leituras_ed >= 10 and inicios_insc == 0:
            recs.append(
                {
                    "prioridade": "ESTRATEGICA",
                    "area": "Conversão de Candidatos",
                    "titulo": (
                        f"{leituras_ed} consultas a páginas de editais sem avanço registrado "
                        "para início de inscrição"
                    ),
                    "acao_recomendada": (
                        "Destaque uma campanha com botão direto para o edital aberto e divulgue "
                        "links rastreados (UTM) de WhatsApp e Instagram."
                    ),
                }
            )

        # 5. Direcionamento Regional de Campanhas (Geolocalização UF / Polos)
        if geo["uf_lider"] != "Sem UF identificada":
            polo_top = (
                geo["cidades_polo"][0]["cidade_label"]
                if geo["cidades_polo"] and not geo["cidades_polo"][0]["agrupado_k_anonimato"]
                else geo["uf_lider"]
            )
            recs.append(
                {
                    "prioridade": "ESTRATEGICA",
                    "area": "Geolocalização & Direcionamento de Campanhas",
                    "titulo": (
                        f"Audiência regional liderada por {geo['uf_lider']} "
                        f"(polo destaque: {polo_top})"
                    ),
                    "acao_recomendada": (
                        "Concentre conjuntos de anúncios (Meta Ads / Google Ads) e links UTM "
                        "de WhatsApp no polo líder e municípios vizinhos para reduzir o custo "
                        "por candidato inscrito."
                    ),
                }
            )

        if not recs:
            recs.append(
                {
                    "prioridade": "INFORMATIVA",
                    "area": "Monitoramento LGPD Ativo",
                    "titulo": (
                        "Coleta anônima de consentimento, perfil de uso e performance pronta"
                    ),
                    "acao_recomendada": (
                        "Conforme os visitantes aceitarem 'Estatísticas & Performance' no aviso "
                        "LGPD, os indicadores de velocidade por rota e horários de pico serão "
                        "alimentados automaticamente aqui."
                    ),
                }
            )

        return recs
