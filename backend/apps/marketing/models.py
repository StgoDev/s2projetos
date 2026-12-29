"""Modelos de Marketing Institucional, Palco Editorial do Hero, Notícias e Tráfego LGPD.

Respeita as Regras 01, 02, 03 e 05:
- `SoftArchiveAuditModel` (zero hard delete) em todas as entidades normativas/institucionais;
- `AuditLogEntry` append-only encadeado por HMAC-SHA256 em toda mutação;
- `MetricaTrafegoDiaria` 100% agregada e anônima (zero CPF, zero IP bruto, zero PII);
- Contingência automática: publicações vinculadas a um `Certame` indisponível
  (`visivel_externamente=False`) ficam automaticamente ocultas na vitrine pública.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime

from django.core.exceptions import ValidationError
from django.db import IntegrityError, models, transaction
from django.db.models import F
from django.utils import timezone

from apps.core_audit.models import AuditLogEntry, SoftArchiveAuditModel
from apps.editais.models import Certame, CertameStatus


def build_clean_slug(raw_text: str, max_len: int = 110) -> str:
    norm = unicodedata.normalize("NFKD", raw_text or "")
    ascii_text = norm.encode("ascii", "ignore").decode("ascii").lower()
    cleaned = re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")
    return (cleaned or "publicacao")[:max_len].strip("-")


def default_compromissos_hero() -> list[dict[str, str]]:
    return [
        {
            "titulo": "Gestão Completa da Demanda",
            "descricao": (
                "Estrutura preparada para planejar, receber inscrições, aplicar avaliações, "
                "julgar recursos e entregar o resultado pronto para convocação."
            ),
        },
        {
            "titulo": "Impessoalidade e Rigor Avaliativo",
            "descricao": (
                "Bancas qualificadas por área de atuação e correção sem identificação do "
                "candidato, assegurando igualdade de condições a todos os participantes."
            ),
        },
        {
            "titulo": "Sigilo e Conformidade Legal",
            "descricao": (
                "Publicações oficiais com código de autenticidade e guarda protegida de "
                "documentos e laudos médicos em conformidade com a LGPD."
            ),
        },
    ]


class ConfiguracaoInstitucionalMarketing(SoftArchiveAuditModel):
    """Singleton auditável das Informações Oficiais da Empresa, Fallback do Hero e Tags LGPD."""

    singleton_key = models.CharField(
        max_length=32,
        unique=True,
        default="OFICIAL",
        editable=False,
    )
    nome_fantasia = models.CharField(max_length=120, default="S2 Projetos")
    razao_social = models.CharField(
        max_length=180,
        default="S2 PROJETOS E SERVICOS LTDA",
    )
    cnpj = models.CharField(max_length=24, blank=True, default="")
    cidade_uf = models.CharField(max_length=100, blank=True, default="Teresina / PI")
    email_institucional = models.EmailField(
        blank=True,
        default="contato@s2projetos.com.br",
    )
    email_suporte_candidato = models.EmailField(
        blank=True,
        default="atendimento@s2projetos.com.br",
    )
    telefone_whatsapp = models.CharField(max_length=40, blank=True, default="")
    horario_atendimento_brt = models.CharField(
        max_length=140,
        default="Segunda a sexta-feira, das 08h às 18h (Horário Oficial de Brasília)",
    )

    # Fallback Institucional do .hero-banner (exibido quando não há campanha principal ativa)
    hero_tag_padrao = models.CharField(
        max_length=140,
        default="S2 Projetos • Organização de Concursos Públicos e Processos Seletivos",
    )
    hero_titulo_padrao = models.CharField(
        max_length=220,
        default=(
            "Capacidade técnica, segurança jurídica e organização completa para seleções públicas."
        ),
    )
    hero_descricao_padrao = models.TextField(
        default=(
            "Conduzimos todas as etapas do certame — da elaboração do edital ao resultado final "
            "homologado — com equipe especializada, rigor legal, cumprimento estrito de prazos e "
            "atendimento transparente aos candidatos e órgãos contratantes."
        ),
    )
    compromissos_padrao = models.JSONField(default=default_compromissos_hero)

    # SEO Institucional
    seo_titulo = models.CharField(
        max_length=160,
        default="S2 Projetos — Gestão de Concursos Públicos e Processos Seletivos",
    )
    seo_descricao = models.TextField(
        default=(
            "S2 Projetos (s2projetos.com.br): planejamento, organização e execução completa de "
            "Concursos Públicos e Processos Seletivos, com segurança jurídica, transparência e "
            "conformidade com a LGPD."
        ),
    )

    # Ferramentas de Gestão de Tráfego do Mercado (isoladas apenas nas rotas públicas sob LGPD)
    gtm_container_id = models.CharField(max_length=32, blank=True, default="")
    ga4_measurement_id = models.CharField(max_length=32, blank=True, default="")
    meta_pixel_id = models.CharField(max_length=32, blank=True, default="")
    google_ads_id = models.CharField(max_length=32, blank=True, default="")
    linkedin_partner_id = models.CharField(max_length=32, blank=True, default="")
    clarity_project_id = models.CharField(max_length=32, blank=True, default="")
    banner_consentimento_ativo = models.BooleanField(default=True)
    priorizar_hero_por_uf_visitante = models.BooleanField(default=False)
    atualizado_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "marketing_configuracao_institucional"

    @classmethod
    def obter_vigente(cls) -> ConfiguracaoInstitucionalMarketing:
        obj = cls.objects.filter(singleton_key="OFICIAL", archived_at__isnull=True).first()
        if obj is not None:
            return obj
        try:
            with transaction.atomic():
                obj, _ = cls.objects.get_or_create(singleton_key="OFICIAL")
                return obj
        except IntegrityError:
            return cls.objects.get(singleton_key="OFICIAL")

    @property
    def possui_tags_externas_configuradas(self) -> bool:
        return any(
            bool(val.strip())
            for val in (
                self.gtm_container_id,
                self.ga4_measurement_id,
                self.meta_pixel_id,
                self.google_ads_id,
                self.linkedin_partner_id,
                self.clarity_project_id,
            )
        )


class CategoriaPublicacaoMarketing(models.TextChoices):
    INSCRICOES_ABERTAS = "INSCRICOES_ABERTAS", "Inscrições Abertas"
    COMUNICADO_OFICIAL = "COMUNICADO_OFICIAL", "Comunicado Oficial"
    RESULTADO_CONVOCACAO = "RESULTADO_CONVOCACAO", "Resultados & Convocações"
    CAMPANHA_CERTAME = "CAMPANHA_CERTAME", "Campanha de Certame"
    INSTITUCIONAL_B2G = "INSTITUCIONAL_B2G", "Institucional / Órgãos Públicos"


class PosicaoVitrineMarketing(models.TextChoices):
    HERO_DESTAQUE = "HERO_DESTAQUE", "Destaque Principal do Hero (Esquerda) + Portal Notícias"
    HERO_NOTICIA = "HERO_NOTICIA", "Mural de Notícias do Hero (Direita) + Portal Notícias"
    PORTAL_NOTICIAS = "PORTAL_NOTICIAS", "Somente no Portal de Notícias (/noticias)"


class PublicacaoMarketing(SoftArchiveAuditModel):
    """Notícia oficial, comunicado ou campanha exibida no `.hero-banner` e em `/noticias`."""

    titulo = models.CharField(max_length=200)
    slug = models.SlugField(max_length=130, unique=True, db_index=True)
    categoria = models.CharField(
        max_length=32,
        choices=CategoriaPublicacaoMarketing.choices,
        default=CategoriaPublicacaoMarketing.COMUNICADO_OFICIAL,
        db_index=True,
    )
    selo_editorial = models.CharField(max_length=90, blank=True, default="")
    resumo_hero = models.CharField(max_length=360)
    conteudo_completo = models.TextField()
    posicao_vitrine = models.CharField(
        max_length=24,
        choices=PosicaoVitrineMarketing.choices,
        default=PosicaoVitrineMarketing.HERO_NOTICIA,
        db_index=True,
    )
    certame = models.ForeignKey(
        Certame,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="publicacoes_marketing",
    )
    cta_texto = models.CharField(max_length=70, blank=True, default="")
    cta_url = models.CharField(max_length=255, blank=True, default="")
    utm_campaign = models.CharField(max_length=80, blank=True, default="")
    imagem_social_key = models.CharField(max_length=255, blank=True, default="")
    imagem_social_sha256 = models.CharField(
        max_length=64,
        blank=True,
        default="",
        db_index=True,
    )
    imagem_social_mime = models.CharField(max_length=32, blank=True, default="")
    imagem_social_alt = models.CharField(max_length=180, blank=True, default="")
    ordem_prioridade = models.PositiveSmallIntegerField(default=10, db_index=True)
    visivel_externamente = models.BooleanField(default=True, db_index=True)
    ocultado_motivo = models.CharField(max_length=240, blank=True, default="")
    publicar_em = models.DateTimeField(default=timezone.now, db_index=True)
    expirar_em = models.DateTimeField(null=True, blank=True, db_index=True)
    criado_por_id = models.CharField(max_length=64)
    atualizado_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "marketing_publicacao"
        ordering = ["ordem_prioridade", "-publicar_em", "-created_at"]

    def __str__(self) -> str:
        return f"{self.titulo} ({self.posicao_vitrine})"

    def esta_ativa_na_vitrine_publica(self, ref_now: datetime | None = None) -> bool:
        if self.archived_at is not None or not self.visivel_externamente:
            return False
        now = ref_now or timezone.now()
        if self.publicar_em and self.publicar_em > now:
            return False
        if self.expirar_em and self.expirar_em < now:
            return False
        if self.certame_id is not None:
            c = self.certame
            if (
                c.archived_at is not None
                or not c.visivel_externamente
                or c.status in {CertameStatus.RASCUNHO, CertameStatus.ANULADO}
            ):
                return False
        return True

    @classmethod
    def gerar_slug_unico(cls, titulo: str, exclude_pk=None) -> str:
        base = build_clean_slug(titulo, max_len=110)
        candidate = base
        seq = 2
        qs = cls.objects.all()
        if exclude_pk is not None:
            qs = qs.exclude(pk=exclude_pk)
        while qs.filter(slug=candidate).exists():
            candidate = f"{base}-{seq}"
            seq += 1
        return candidate

    @transaction.atomic
    def alterar_visibilidade(
        self,
        *,
        visivel: bool,
        motivo: str,
        actor_id: str,
        actor_role: str,
    ) -> None:
        motivo_limpo = (motivo or "").strip()
        if not visivel and len(motivo_limpo) < 6:
            raise ValidationError(
                "Informe o motivo (mínimo de 6 caracteres) para tornar a publicação indisponível."
            )
        locked = PublicacaoMarketing.objects.select_for_update().get(pk=self.pk)
        old_vis = locked.visivel_externamente
        locked.visivel_externamente = visivel
        locked.ocultado_motivo = "" if visivel else motivo_limpo
        locked.atualizado_por_id = actor_id
        locked.save(
            update_fields=[
                "visivel_externamente",
                "ocultado_motivo",
                "atualizado_por_id",
                "updated_at",
            ]
        )
        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="MARKETING_PUBLICACAO_VISIBILITY_CHANGED",
            entity_type="PublicacaoMarketing",
            entity_id=str(locked.pk),
            diff_payload={
                "slug": locked.slug,
                "titulo": locked.titulo,
                "previous_visible": old_vis,
                "new_visible": visivel,
                "motivo": motivo_limpo or "Liberação na vitrine pública",
            },
        )
        self.visivel_externamente = locked.visivel_externamente
        self.ocultado_motivo = locked.ocultado_motivo


class TipoEventoTrafego(models.TextChoices):
    VISITA_VITRINE = "VISITA_VITRINE", "Visita na Página Inicial / Vitrine"
    CLIQUE_DESTAQUE_HERO = "CLIQUE_DESTAQUE_HERO", "Clique em Campanha/Destaque do Hero"
    LEITURA_NOTICIA = "LEITURA_NOTICIA", "Leitura de Notícia ou Comunicado"
    LEITURA_EDITAL = "LEITURA_EDITAL", "Visualização de Página de Edital"
    DOWNLOAD_PDF_EDITAL = "DOWNLOAD_PDF_EDITAL", "Download do PDF Oficial de Edital"
    LEITURA_ENGAJADA_30S = "LEITURA_ENGAJADA_30S", "Leitura Engajada (>= 30s)"
    INICIO_INSCRICAO = "INICIO_INSCRICAO", "Acesso ao Fluxo de Inscrição"
    SOLICITACAO_ORGAO_B2G = "SOLICITACAO_ORGAO_B2G", "Solicitação de Proposta por Órgão Público"


class MetricaTrafegoDiaria(models.Model):
    """Telemetria First-Party 100% agregada e livre de PII (conformidade LGPD Art. 6º)."""

    id = models.BigAutoField(primary_key=True)
    data_brt = models.DateField(db_index=True)
    tipo_evento = models.CharField(
        max_length=32,
        choices=TipoEventoTrafego.choices,
        db_index=True,
    )
    utm_source = models.CharField(max_length=64, default="direto", db_index=True)
    utm_medium = models.CharField(max_length=64, default="organico")
    utm_campaign = models.CharField(max_length=80, default="institucional", db_index=True)
    dispositivo = models.CharField(max_length=16, default="desktop")
    slug_referencia = models.CharField(max_length=130, blank=True, default="")
    contagem = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "marketing_metrica_trafego_diaria"
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "data_brt",
                    "tipo_evento",
                    "utm_source",
                    "utm_medium",
                    "utm_campaign",
                    "dispositivo",
                    "slug_referencia",
                ],
                name="uniq_metrica_trafego_bucket_diario",
            ),
        ]

    @classmethod
    def registrar_evento_agregado(
        cls,
        *,
        data_brt,
        tipo_evento: str,
        utm_source: str = "",
        utm_medium: str = "",
        utm_campaign: str = "",
        dispositivo: str = "desktop",
        slug_referencia: str = "",
    ) -> None:
        src = re.sub(r"[^a-zA-Z0-9_.-]", "", (utm_source or "").strip().lower())[:64] or "direto"
        med = re.sub(r"[^a-zA-Z0-9_.-]", "", (utm_medium or "").strip().lower())[:64] or "organico"
        cmp = (
            re.sub(r"[^a-zA-Z0-9_.-]", "", (utm_campaign or "").strip().lower())[:80]
            or "institucional"
        )
        disp = "mobile" if (dispositivo or "").lower() == "mobile" else "desktop"
        ref = re.sub(r"[^a-zA-Z0-9_/-]", "", (slug_referencia or "").strip())[:130]

        updated = cls.objects.filter(
            data_brt=data_brt,
            tipo_evento=tipo_evento,
            utm_source=src,
            utm_medium=med,
            utm_campaign=cmp,
            dispositivo=disp,
            slug_referencia=ref,
        ).update(contagem=F("contagem") + 1, updated_at=timezone.now())

        if updated == 0:
            try:
                with transaction.atomic():
                    cls.objects.create(
                        data_brt=data_brt,
                        tipo_evento=tipo_evento,
                        utm_source=src,
                        utm_medium=med,
                        utm_campaign=cmp,
                        dispositivo=disp,
                        slug_referencia=ref,
                        contagem=1,
                    )
            except IntegrityError:
                cls.objects.filter(
                    data_brt=data_brt,
                    tipo_evento=tipo_evento,
                    utm_source=src,
                    utm_medium=med,
                    utm_campaign=cmp,
                    dispositivo=disp,
                    slug_referencia=ref,
                ).update(contagem=F("contagem") + 1, updated_at=timezone.now())


class StatusSolicitacaoOrgao(models.TextChoices):
    NOVA = "NOVA", "Nova Solicitação"
    EM_ATENDIMENTO = "EM_ATENDIMENTO", "Em Atendimento Técnico"
    PROPOSTA_ENVIADA = "PROPOSTA_ENVIADA", "Proposta / ETP Enviado"
    CONVERTIDA = "CONVERTIDA", "Contratada / Convertida"
    ARQUIVADA = "ARQUIVADA", "Encerrada / Arquivada"


class SolicitacaoPropostaOrgao(SoftArchiveAuditModel):
    """Canal institucional B2G para Prefeituras, Câmaras, Autarquias e Conselhos."""

    protocolo = models.CharField(max_length=36, unique=True, db_index=True)
    orgao_nome = models.CharField(max_length=180)
    municipio_uf = models.CharField(max_length=100)
    nome_contato = models.CharField(max_length=140)
    cargo_contato = models.CharField(max_length=100, blank=True, default="")
    email_institucional = models.EmailField()
    telefone = models.CharField(max_length=40)
    escopo_demanda = models.TextField()
    utm_source = models.CharField(max_length=64, blank=True, default="direto")
    utm_campaign = models.CharField(max_length=80, blank=True, default="institucional")
    status = models.CharField(
        max_length=24,
        choices=StatusSolicitacaoOrgao.choices,
        default=StatusSolicitacaoOrgao.NOVA,
        db_index=True,
    )
    observacao_interna = models.TextField(blank=True, default="")
    atendido_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "marketing_solicitacao_proposta_orgao"
        ordering = ["-created_at"]


VALID_ROTA_GRUPOS = (
    "home",
    "editais_lista",
    "edital_detalhe",
    "noticias_lista",
    "noticia_detalhe",
)
VALID_DISPOSITIVOS = ("mobile", "tablet", "desktop")
VALID_CONEXOES = ("rapida_wifi_4g", "movel_lenta_3g_2g", "nao_informada")


class TipoDecisaoConsentimentoLgpd(models.TextChoices):
    ACEITE_COMPLETO = (
        "ACEITE_COMPLETO",
        "Aceite Completo (Estatísticas & Comunicação)",
    )
    PERSONALIZADO_ESTATISTICAS = (
        "PERSONALIZADO_ESTATISTICAS",
        "Personalizado (Estatísticas & Performance)",
    )
    APENAS_ESSENCIAIS = (
        "APENAS_ESSENCIAIS",
        "Apenas Cookies Essenciais",
    )
    REVOGACAO_PREFERENCIAS = (
        "REVOGACAO_PREFERENCIAS",
        "Revisão / Revogação na Central LGPD",
    )


class MetricaConsentimentoDiaria(models.Model):
    """Contagem diária 100% anônima das preferências de privacidade e cookies (LGPD)."""

    id = models.BigAutoField(primary_key=True)
    data_brt = models.DateField(db_index=True)
    decisao = models.CharField(
        max_length=36,
        choices=TipoDecisaoConsentimentoLgpd.choices,
        db_index=True,
    )
    contagem = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "marketing_metrica_consentimento_diaria"
        constraints = [
            models.UniqueConstraint(
                fields=["data_brt", "decisao"],
                name="uniq_metrica_consentimento_diaria",
            ),
        ]

    @classmethod
    def registrar_decisao(cls, *, data_brt, decisao: str) -> None:
        if decisao not in TipoDecisaoConsentimentoLgpd.values:
            return
        updated = cls.objects.filter(
            data_brt=data_brt,
            decisao=decisao,
        ).update(contagem=F("contagem") + 1, updated_at=timezone.now())
        if updated == 0:
            try:
                with transaction.atomic():
                    cls.objects.create(data_brt=data_brt, decisao=decisao, contagem=1)
            except IntegrityError:
                cls.objects.filter(data_brt=data_brt, decisao=decisao).update(
                    contagem=F("contagem") + 1,
                    updated_at=timezone.now(),
                )


class FaixaHorariaBrt(models.TextChoices):
    MANHA_06_12 = "MANHA_06_12", "Manhã (06h às 11h59 BRT)"
    TARDE_12_18 = "TARDE_12_18", "Tarde (12h às 17h59 BRT)"
    NOITE_18_00 = "NOITE_18_00", "Noite (18h às 23h59 BRT)"
    MADRUGADA_00_06 = "MADRUGADA_00_06", "Madrugada (00h às 05h59 BRT)"


class MetricaPerfilAcessoDiaria(models.Model):
    """Estatística anônima agregada do perfil técnico, rota e turno dos usuários (LGPD)."""

    id = models.BigAutoField(primary_key=True)
    data_brt = models.DateField(db_index=True)
    rota_grupo = models.CharField(max_length=32, db_index=True)
    dispositivo = models.CharField(max_length=16, default="desktop")
    tipo_conexao = models.CharField(max_length=24, default="nao_informada")
    faixa_horaria_brt = models.CharField(
        max_length=20,
        choices=FaixaHorariaBrt.choices,
        default=FaixaHorariaBrt.TARDE_12_18,
    )
    contagem = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "marketing_metrica_perfil_acesso_diaria"
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "data_brt",
                    "rota_grupo",
                    "dispositivo",
                    "tipo_conexao",
                    "faixa_horaria_brt",
                ],
                name="uniq_metrica_perfil_acesso_diaria",
            ),
        ]

    @staticmethod
    def classificar_faixa_horaria_brt(hora_brt: int) -> str:
        if 6 <= hora_brt < 12:
            return FaixaHorariaBrt.MANHA_06_12
        if 12 <= hora_brt < 18:
            return FaixaHorariaBrt.TARDE_12_18
        if 18 <= hora_brt <= 23:
            return FaixaHorariaBrt.NOITE_18_00
        return FaixaHorariaBrt.MADRUGADA_00_06

    @classmethod
    def registrar_acesso(
        cls,
        *,
        data_brt,
        rota_grupo: str,
        dispositivo: str,
        tipo_conexao: str,
        hora_brt: int,
    ) -> None:
        rota = rota_grupo if rota_grupo in VALID_ROTA_GRUPOS else "home"
        disp = dispositivo if dispositivo in VALID_DISPOSITIVOS else "desktop"
        conn = tipo_conexao if tipo_conexao in VALID_CONEXOES else "nao_informada"
        faixa = cls.classificar_faixa_horaria_brt(hora_brt)

        updated = cls.objects.filter(
            data_brt=data_brt,
            rota_grupo=rota,
            dispositivo=disp,
            tipo_conexao=conn,
            faixa_horaria_brt=faixa,
        ).update(contagem=F("contagem") + 1, updated_at=timezone.now())

        if updated == 0:
            try:
                with transaction.atomic():
                    cls.objects.create(
                        data_brt=data_brt,
                        rota_grupo=rota,
                        dispositivo=disp,
                        tipo_conexao=conn,
                        faixa_horaria_brt=faixa,
                        contagem=1,
                    )
            except IntegrityError:
                cls.objects.filter(
                    data_brt=data_brt,
                    rota_grupo=rota,
                    dispositivo=disp,
                    tipo_conexao=conn,
                    faixa_horaria_brt=faixa,
                ).update(contagem=F("contagem") + 1, updated_at=timezone.now())


class MetricaPerformanceRotaDiaria(models.Model):
    """Telemetria RUM (Web Vitals: TTFB, LCP e Interatividade) agregada por rota e dispositivo."""

    id = models.BigAutoField(primary_key=True)
    data_brt = models.DateField(db_index=True)
    rota_grupo = models.CharField(max_length=32, db_index=True)
    dispositivo = models.CharField(max_length=16, default="desktop")
    amostras = models.PositiveIntegerField(default=0)
    soma_ttfb_ms = models.BigIntegerField(default=0)
    soma_lcp_ms = models.BigIntegerField(default=0)
    soma_dom_interactive_ms = models.BigIntegerField(default=0)
    rapidos_count = models.PositiveIntegerField(default=0)
    moderados_count = models.PositiveIntegerField(default=0)
    lentos_count = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "marketing_metrica_performance_rota_diaria"
        constraints = [
            models.UniqueConstraint(
                fields=["data_brt", "rota_grupo", "dispositivo"],
                name="uniq_metrica_perf_rota_diaria",
            ),
        ]

    @classmethod
    def registrar_amostra(
        cls,
        *,
        data_brt,
        rota_grupo: str,
        dispositivo: str,
        ttfb_ms: int,
        lcp_ms: int,
        dom_interactive_ms: int,
    ) -> None:
        rota = rota_grupo if rota_grupo in VALID_ROTA_GRUPOS else "home"
        disp = dispositivo if dispositivo in VALID_DISPOSITIVOS else "desktop"

        safe_ttfb = max(1, min(60000, int(ttfb_ms or 0)))
        safe_lcp = max(1, min(60000, int(lcp_ms or safe_ttfb)))
        safe_dom = max(1, min(60000, int(dom_interactive_ms or safe_ttfb)))

        inc_rap = 1 if safe_lcp <= 2500 else 0
        inc_mod = 1 if 2500 < safe_lcp <= 4000 else 0
        inc_len = 1 if safe_lcp > 4000 else 0

        updated = cls.objects.filter(
            data_brt=data_brt,
            rota_grupo=rota,
            dispositivo=disp,
        ).update(
            amostras=F("amostras") + 1,
            soma_ttfb_ms=F("soma_ttfb_ms") + safe_ttfb,
            soma_lcp_ms=F("soma_lcp_ms") + safe_lcp,
            soma_dom_interactive_ms=F("soma_dom_interactive_ms") + safe_dom,
            rapidos_count=F("rapidos_count") + inc_rap,
            moderados_count=F("moderados_count") + inc_mod,
            lentos_count=F("lentos_count") + inc_len,
            updated_at=timezone.now(),
        )

        if updated == 0:
            try:
                with transaction.atomic():
                    cls.objects.create(
                        data_brt=data_brt,
                        rota_grupo=rota,
                        dispositivo=disp,
                        amostras=1,
                        soma_ttfb_ms=safe_ttfb,
                        soma_lcp_ms=safe_lcp,
                        soma_dom_interactive_ms=safe_dom,
                        rapidos_count=inc_rap,
                        moderados_count=inc_mod,
                        lentos_count=inc_len,
                    )
            except IntegrityError:
                cls.objects.filter(
                    data_brt=data_brt,
                    rota_grupo=rota,
                    dispositivo=disp,
                ).update(
                    amostras=F("amostras") + 1,
                    soma_ttfb_ms=F("soma_ttfb_ms") + safe_ttfb,
                    soma_lcp_ms=F("soma_lcp_ms") + safe_lcp,
                    soma_dom_interactive_ms=F("soma_dom_interactive_ms") + safe_dom,
                    rapidos_count=F("rapidos_count") + inc_rap,
                    moderados_count=F("moderados_count") + inc_mod,
                    lentos_count=F("lentos_count") + inc_len,
                    updated_at=timezone.now(),
                )


class MetricaGeograficaDiaria(models.Model):
    """Métrica geográfica 100% agregada e livre de IP bruto para direcionamento de campanhas."""

    id = models.BigAutoField(primary_key=True)
    data_brt = models.DateField(db_index=True)
    tipo_evento = models.CharField(
        max_length=32,
        choices=TipoEventoTrafego.choices,
        db_index=True,
    )
    uf_origem = models.CharField(
        max_length=20,
        default="NAO_IDENTIFICADA",
        db_index=True,
    )
    macro_regiao = models.CharField(max_length=24, default="NAO_IDENTIFICADA")
    cidade_polo = models.CharField(max_length=80, blank=True, default="")
    uf_interesse_certame = models.CharField(
        max_length=8,
        blank=True,
        default="",
        db_index=True,
    )
    utm_source = models.CharField(max_length=64, default="direto")
    utm_campaign = models.CharField(max_length=80, default="institucional")
    contagem = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "marketing_metrica_geografica_diaria"
        constraints = [
            models.UniqueConstraint(
                fields=[
                    "data_brt",
                    "tipo_evento",
                    "uf_origem",
                    "cidade_polo",
                    "uf_interesse_certame",
                    "utm_source",
                    "utm_campaign",
                ],
                name="uniq_metrica_geografica_bucket_diario",
            ),
        ]

    @classmethod
    def registrar_evento_geografico(
        cls,
        *,
        data_brt,
        tipo_evento: str,
        uf_origem: str,
        macro_regiao: str,
        cidade_polo: str = "",
        uf_interesse_certame: str = "",
        utm_source: str = "",
        utm_medium_unused: str = "",
        utm_campaign: str = "",
    ) -> None:
        del utm_medium_unused
        src = (
            re.sub(r"[^a-zA-Z0-9_.-]", "", (utm_source or "").strip().lower())[:64]
            or "direto"
        )
        cmp = (
            re.sub(r"[^a-zA-Z0-9_.-]", "", (utm_campaign or "").strip().lower())[:80]
            or "institucional"
        )
        uf_o = (uf_origem or "NAO_IDENTIFICADA").strip().upper()[:20]
        macro = (macro_regiao or "NAO_IDENTIFICADA").strip().upper()[:24]
        cid = (cidade_polo or "").strip()[:80]
        uf_int = (uf_interesse_certame or "").strip().upper()[:8]

        updated = cls.objects.filter(
            data_brt=data_brt,
            tipo_evento=tipo_evento,
            uf_origem=uf_o,
            cidade_polo=cid,
            uf_interesse_certame=uf_int,
            utm_source=src,
            utm_campaign=cmp,
        ).update(contagem=F("contagem") + 1, updated_at=timezone.now())

        if updated == 0:
            try:
                with transaction.atomic():
                    cls.objects.create(
                        data_brt=data_brt,
                        tipo_evento=tipo_evento,
                        uf_origem=uf_o,
                        macro_regiao=macro,
                        cidade_polo=cid,
                        uf_interesse_certame=uf_int,
                        utm_source=src,
                        utm_campaign=cmp,
                        contagem=1,
                    )
            except IntegrityError:
                cls.objects.filter(
                    data_brt=data_brt,
                    tipo_evento=tipo_evento,
                    uf_origem=uf_o,
                    cidade_polo=cid,
                    uf_interesse_certame=uf_int,
                    utm_source=src,
                    utm_campaign=cmp,
                ).update(contagem=F("contagem") + 1, updated_at=timezone.now())
