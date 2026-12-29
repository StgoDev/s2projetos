"""Migração inicial do módulo `apps.marketing`."""

import uuid

import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models

import apps.marketing.models


class Migration(migrations.Migration):
    initial = True

    dependencies = [
        ("editais", "0004_certame_visibilidade_externa_contingencia"),
    ]

    operations = [
        migrations.CreateModel(
            name="ConfiguracaoInstitucionalMarketing",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("archived_at", models.DateTimeField(blank=True, db_index=True, null=True)),
                ("anonymized_at", models.DateTimeField(blank=True, null=True)),
                (
                    "singleton_key",
                    models.CharField(
                        default="OFICIAL",
                        editable=False,
                        max_length=32,
                        unique=True,
                    ),
                ),
                ("nome_fantasia", models.CharField(default="S2 Projetos", max_length=120)),
                (
                    "razao_social",
                    models.CharField(
                        default="S2 Projetos e Consultoria em Seleções Públicas",
                        max_length=180,
                    ),
                ),
                ("cnpj", models.CharField(blank=True, default="", max_length=24)),
                (
                    "cidade_uf",
                    models.CharField(blank=True, default="Teresina / PI", max_length=100),
                ),
                (
                    "email_institucional",
                    models.EmailField(
                        blank=True,
                        default="contato@s2projetos.com.br",
                        max_length=254,
                    ),
                ),
                (
                    "email_suporte_candidato",
                    models.EmailField(
                        blank=True,
                        default="atendimento@s2projetos.com.br",
                        max_length=254,
                    ),
                ),
                ("telefone_whatsapp", models.CharField(blank=True, default="", max_length=40)),
                (
                    "horario_atendimento_brt",
                    models.CharField(
                        default=(
                            "Segunda a sexta-feira, das 08h às 18h "
                            "(Horário Oficial de Brasília)"
                        ),
                        max_length=140,
                    ),
                ),
                (
                    "hero_tag_padrao",
                    models.CharField(
                        default=(
                            "S2 Projetos • Organização de Concursos Públicos e "
                            "Processos Seletivos"
                        ),
                        max_length=140,
                    ),
                ),
                (
                    "hero_titulo_padrao",
                    models.CharField(
                        default=(
                            "Capacidade técnica, segurança jurídica e organização completa "
                            "para seleções públicas."
                        ),
                        max_length=220,
                    ),
                ),
                (
                    "hero_descricao_padrao",
                    models.TextField(
                        default=(
                            "Conduzimos todas as etapas do certame — da elaboração do edital "
                            "ao resultado final homologado — com equipe especializada, rigor "
                            "legal, cumprimento estrito de prazos e atendimento transparente "
                            "aos candidatos e órgãos contratantes."
                        ),
                    ),
                ),
                (
                    "compromissos_padrao",
                    models.JSONField(default=apps.marketing.models.default_compromissos_hero),
                ),
                (
                    "seo_titulo",
                    models.CharField(
                        default=(
                            "S2 Projetos — Gestão de Concursos Públicos e Processos Seletivos"
                        ),
                        max_length=160,
                    ),
                ),
                (
                    "seo_descricao",
                    models.TextField(
                        default=(
                            "S2 Projetos (s2projetos.com.br): planejamento, organização e "
                            "execução completa de Concursos Públicos e Processos Seletivos, "
                            "com segurança jurídica, transparência e conformidade com a LGPD."
                        ),
                    ),
                ),
                ("gtm_container_id", models.CharField(blank=True, default="", max_length=32)),
                ("ga4_measurement_id", models.CharField(blank=True, default="", max_length=32)),
                ("meta_pixel_id", models.CharField(blank=True, default="", max_length=32)),
                ("google_ads_id", models.CharField(blank=True, default="", max_length=32)),
                ("linkedin_partner_id", models.CharField(blank=True, default="", max_length=32)),
                ("clarity_project_id", models.CharField(blank=True, default="", max_length=32)),
                ("banner_consentimento_ativo", models.BooleanField(default=True)),
                ("atualizado_por_id", models.CharField(blank=True, default="", max_length=64)),
            ],
            options={
                "db_table": "marketing_configuracao_institucional",
            },
        ),
        migrations.CreateModel(
            name="PublicacaoMarketing",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("archived_at", models.DateTimeField(blank=True, db_index=True, null=True)),
                ("anonymized_at", models.DateTimeField(blank=True, null=True)),
                ("titulo", models.CharField(max_length=200)),
                ("slug", models.SlugField(max_length=130, unique=True)),
                (
                    "categoria",
                    models.CharField(
                        choices=[
                            ("INSCRICOES_ABERTAS", "Inscrições Abertas"),
                            ("COMUNICADO_OFICIAL", "Comunicado Oficial"),
                            ("RESULTADO_CONVOCACAO", "Resultados & Convocações"),
                            ("CAMPANHA_CERTAME", "Campanha de Certame"),
                            ("INSTITUCIONAL_B2G", "Institucional / Órgãos Públicos"),
                        ],
                        db_index=True,
                        default="COMUNICADO_OFICIAL",
                        max_length=32,
                    ),
                ),
                ("selo_editorial", models.CharField(blank=True, default="", max_length=90)),
                ("resumo_hero", models.CharField(max_length=360)),
                ("conteudo_completo", models.TextField()),
                (
                    "posicao_vitrine",
                    models.CharField(
                        choices=[
                            (
                                "HERO_DESTAQUE",
                                "Destaque Principal do Hero (Esquerda) + Portal Notícias",
                            ),
                            (
                                "HERO_NOTICIA",
                                "Mural de Notícias do Hero (Direita) + Portal Notícias",
                            ),
                            ("PORTAL_NOTICIAS", "Somente no Portal de Notícias (/noticias)"),
                        ],
                        db_index=True,
                        default="HERO_NOTICIA",
                        max_length=24,
                    ),
                ),
                ("cta_texto", models.CharField(blank=True, default="", max_length=70)),
                ("cta_url", models.CharField(blank=True, default="", max_length=255)),
                ("utm_campaign", models.CharField(blank=True, default="", max_length=80)),
                (
                    "ordem_prioridade",
                    models.PositiveSmallIntegerField(db_index=True, default=10),
                ),
                ("visivel_externamente", models.BooleanField(db_index=True, default=True)),
                ("ocultado_motivo", models.CharField(blank=True, default="", max_length=240)),
                (
                    "publicar_em",
                    models.DateTimeField(db_index=True, default=django.utils.timezone.now),
                ),
                ("expirar_em", models.DateTimeField(blank=True, db_index=True, null=True)),
                ("criado_por_id", models.CharField(max_length=64)),
                ("atualizado_por_id", models.CharField(blank=True, default="", max_length=64)),
                (
                    "certame",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="publicacoes_marketing",
                        to="editais.certame",
                    ),
                ),
            ],
            options={
                "db_table": "marketing_publicacao",
                "ordering": ["ordem_prioridade", "-publicar_em", "-created_at"],
            },
        ),
        migrations.CreateModel(
            name="MetricaTrafegoDiaria",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("data_brt", models.DateField(db_index=True)),
                (
                    "tipo_evento",
                    models.CharField(
                        choices=[
                            ("VISITA_VITRINE", "Visita na Página Inicial / Vitrine"),
                            (
                                "CLIQUE_DESTAQUE_HERO",
                                "Clique em Campanha/Destaque do Hero",
                            ),
                            ("LEITURA_NOTICIA", "Leitura de Notícia ou Comunicado"),
                            ("LEITURA_EDITAL", "Visualização de Página de Edital"),
                            ("INICIO_INSCRICAO", "Acesso ao Fluxo de Inscrição"),
                            (
                                "SOLICITACAO_ORGAO_B2G",
                                "Solicitação de Proposta por Órgão Público",
                            ),
                        ],
                        db_index=True,
                        max_length=32,
                    ),
                ),
                ("utm_source", models.CharField(db_index=True, default="direto", max_length=64)),
                ("utm_medium", models.CharField(default="organico", max_length=64)),
                (
                    "utm_campaign",
                    models.CharField(db_index=True, default="institucional", max_length=80),
                ),
                ("dispositivo", models.CharField(default="desktop", max_length=16)),
                ("slug_referencia", models.CharField(blank=True, default="", max_length=130)),
                ("contagem", models.PositiveIntegerField(default=0)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "marketing_metrica_trafego_diaria",
                "constraints": [
                    models.UniqueConstraint(
                        fields=(
                            "data_brt",
                            "tipo_evento",
                            "utm_source",
                            "utm_medium",
                            "utm_campaign",
                            "dispositivo",
                            "slug_referencia",
                        ),
                        name="uniq_metrica_trafego_bucket_diario",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="SolicitacaoPropostaOrgao",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("archived_at", models.DateTimeField(blank=True, db_index=True, null=True)),
                ("anonymized_at", models.DateTimeField(blank=True, null=True)),
                ("protocolo", models.CharField(db_index=True, max_length=36, unique=True)),
                ("orgao_nome", models.CharField(max_length=180)),
                ("municipio_uf", models.CharField(max_length=100)),
                ("nome_contato", models.CharField(max_length=140)),
                ("cargo_contato", models.CharField(blank=True, default="", max_length=100)),
                ("email_institucional", models.EmailField(max_length=254)),
                ("telefone", models.CharField(max_length=40)),
                ("escopo_demanda", models.TextField()),
                ("utm_source", models.CharField(blank=True, default="direto", max_length=64)),
                (
                    "utm_campaign",
                    models.CharField(blank=True, default="institucional", max_length=80),
                ),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("NOVA", "Nova Solicitação"),
                            ("EM_ATENDIMENTO", "Em Atendimento Técnico"),
                            ("PROPOSTA_ENVIADA", "Proposta / ETP Enviado"),
                            ("CONVERTIDA", "Contratada / Convertida"),
                            ("ARQUIVADA", "Encerrada / Arquivada"),
                        ],
                        db_index=True,
                        default="NOVA",
                        max_length=24,
                    ),
                ),
                ("observacao_interna", models.TextField(blank=True, default="")),
                ("atendido_por_id", models.CharField(blank=True, default="", max_length=64)),
            ],
            options={
                "db_table": "marketing_solicitacao_proposta_orgao",
                "ordering": ["-created_at"],
            },
        ),
    ]
