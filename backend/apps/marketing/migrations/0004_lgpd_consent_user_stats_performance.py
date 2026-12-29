"""Adiciona tabelas agregadas e 100% anônimas para:
1. Preferências de Consentimento LGPD (`MetricaConsentimentoDiaria`);
2. Perfil de Acesso, Rede e Faixa Horária BRT (`MetricaPerfilAcessoDiaria`);
3. Telemetria RUM de Performance Web Vitals por Rota (`MetricaPerformanceRotaDiaria`)."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0003_publicacao_imagem_social"),
    ]

    operations = [
        migrations.AlterField(
            model_name="metricatrafegodiaria",
            name="tipo_evento",
            field=models.CharField(
                choices=[
                    ("VISITA_VITRINE", "Visita na Página Inicial / Vitrine"),
                    ("CLIQUE_DESTAQUE_HERO", "Clique em Campanha/Destaque do Hero"),
                    ("LEITURA_NOTICIA", "Leitura de Notícia ou Comunicado"),
                    ("LEITURA_EDITAL", "Visualização de Página de Edital"),
                    ("DOWNLOAD_PDF_EDITAL", "Download do PDF Oficial de Edital"),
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
        migrations.CreateModel(
            name="MetricaConsentimentoDiaria",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("data_brt", models.DateField(db_index=True)),
                (
                    "decisao",
                    models.CharField(
                        choices=[
                            (
                                "ACEITE_COMPLETO",
                                "Aceite Completo (Estatísticas & Comunicação)",
                            ),
                            (
                                "PERSONALIZADO_ESTATISTICAS",
                                "Personalizado (Estatísticas & Performance)",
                            ),
                            ("APENAS_ESSENCIAIS", "Apenas Cookies Essenciais"),
                            (
                                "REVOGACAO_PREFERENCIAS",
                                "Revisão / Revogação na Central LGPD",
                            ),
                        ],
                        db_index=True,
                        max_length=36,
                    ),
                ),
                ("contagem", models.PositiveIntegerField(default=0)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "marketing_metrica_consentimento_diaria",
                "constraints": [
                    models.UniqueConstraint(
                        fields=("data_brt", "decisao"),
                        name="uniq_metrica_consentimento_diaria",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="MetricaPerfilAcessoDiaria",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("data_brt", models.DateField(db_index=True)),
                ("rota_grupo", models.CharField(db_index=True, max_length=32)),
                ("dispositivo", models.CharField(default="desktop", max_length=16)),
                (
                    "tipo_conexao",
                    models.CharField(default="nao_informada", max_length=24),
                ),
                (
                    "faixa_horaria_brt",
                    models.CharField(
                        choices=[
                            ("MANHA_06_12", "Manhã (06h às 11h59 BRT)"),
                            ("TARDE_12_18", "Tarde (12h às 17h59 BRT)"),
                            ("NOITE_18_00", "Noite (18h às 23h59 BRT)"),
                            ("MADRUGADA_00_06", "Madrugada (00h às 05h59 BRT)"),
                        ],
                        default="TARDE_12_18",
                        max_length=20,
                    ),
                ),
                ("contagem", models.PositiveIntegerField(default=0)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "marketing_metrica_perfil_acesso_diaria",
                "constraints": [
                    models.UniqueConstraint(
                        fields=(
                            "data_brt",
                            "rota_grupo",
                            "dispositivo",
                            "tipo_conexao",
                            "faixa_horaria_brt",
                        ),
                        name="uniq_metrica_perfil_acesso_diaria",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="MetricaPerformanceRotaDiaria",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("data_brt", models.DateField(db_index=True)),
                ("rota_grupo", models.CharField(db_index=True, max_length=32)),
                ("dispositivo", models.CharField(default="desktop", max_length=16)),
                ("amostras", models.PositiveIntegerField(default=0)),
                ("soma_ttfb_ms", models.BigIntegerField(default=0)),
                ("soma_lcp_ms", models.BigIntegerField(default=0)),
                ("soma_dom_interactive_ms", models.BigIntegerField(default=0)),
                ("rapidos_count", models.PositiveIntegerField(default=0)),
                ("moderados_count", models.PositiveIntegerField(default=0)),
                ("lentos_count", models.PositiveIntegerField(default=0)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "db_table": "marketing_metrica_performance_rota_diaria",
                "constraints": [
                    models.UniqueConstraint(
                        fields=("data_brt", "rota_grupo", "dispositivo"),
                        name="uniq_metrica_perf_rota_diaria",
                    ),
                ],
            },
        ),
    ]
