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
from apps.marketing.models import (
    CategoriaPublicacaoMarketing,
    ConfiguracaoInstitucionalMarketing,
    MetricaTrafegoDiaria,
    PosicaoVitrineMarketing,
    PublicacaoMarketing,
    SolicitacaoPropostaOrgao,
    StatusSolicitacaoOrgao,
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
            "possui_tags_ativas": cfg.possui_tags_externas_configuradas,
        }

    @classmethod
    def obter_vitrine(cls, *, modo_preview_staff: bool = False) -> dict:
        cfg = ConfiguracaoInstitucionalMarketing.obter_vigente()
        now = timezone.now()

        if modo_preview_staff:
            all_pubs = list(
                PublicacaoMarketing.objects.select_related("certame", "certame__orgao")
                .filter(archived_at__isnull=True)
                .order_by("ordem_prioridade", "-publicar_em", "-created_at")[:20]
            )
        else:
            all_pubs = list(cls.build_public_active_queryset(now)[:20])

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
