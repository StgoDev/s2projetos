"""Adiciona `MetricaGeograficaDiaria` (100% anônima, sem IP bruto) e flag opcional
`priorizar_hero_por_uf_visitante` em `ConfiguracaoInstitucionalMarketing`."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0004_lgpd_consent_user_stats_performance"),
    ]

    operations = [
        migrations.AddField(
            model_name="configuracaoinstitucionalmarketing",
            name="priorizar_hero_por_uf_visitante",
            field=models.BooleanField(default=False),
        ),
        migrations.CreateModel(
            name="MetricaGeograficaDiaria",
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
                            (
                                "DOWNLOAD_PDF_EDITAL",
                                "Download do PDF Oficial de Edital",
                            ),
                            ("LEITURA_ENGAJADA_30S", "Leitura Engajada (>= 30s)"),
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
                (
                    "uf_origem",
                    models.CharField(
                        db_index=True,
                        default="NAO_IDENTIFICADA",
                        max_length=20,
                    ),
                ),
                (
                    "macro_regiao",
                    models.CharField(default="NAO_IDENTIFICADA", max_length=24),
                ),
                (
                    "cidade_polo",
                    models.CharField(blank=True, default="", max_length=80),
                ),
                (
                    "uf_interesse_certame",
                    models.CharField(
                        blank=True,
                        db_index=True,
                        default="",
                        max_length=8,
                    ),
                ),
                ("utm_source", models.CharField(default="direto", max_length=64)),
                (
                    "utm_campaign",
                    models.CharField(default="institucional", max_length=80),
                ),
                ("contagem", models.PositiveIntegerField(default=0)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "marketing_metrica_geografica_diaria",
                "constraints": [
                    models.UniqueConstraint(
                        fields=(
                            "data_brt",
                            "tipo_evento",
                            "uf_origem",
                            "cidade_polo",
                            "uf_interesse_certame",
                            "utm_source",
                            "utm_campaign",
                        ),
                        name="uniq_metrica_geografica_bucket_diario",
                    ),
                ],
            },
        ),
    ]
