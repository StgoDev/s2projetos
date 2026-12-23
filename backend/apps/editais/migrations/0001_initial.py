import uuid
from decimal import Decimal

import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models

import apps.editais.models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="OrgaoContratante",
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
                ("nome", models.CharField(max_length=200)),
                ("sigla", models.CharField(db_index=True, max_length=32)),
                ("cnpj", models.CharField(max_length=14, unique=True)),
                ("uf", models.CharField(max_length=2)),
                (
                    "esfera",
                    models.CharField(
                        choices=[
                            ("FEDERAL", "Federal"),
                            ("ESTADUAL", "Estadual"),
                            ("MUNICIPAL", "Municipal"),
                            ("DISTRITAL", "Distrital"),
                        ],
                        max_length=16,
                    ),
                ),
                ("ativo", models.BooleanField(db_index=True, default=True)),
            ],
            options={
                "db_table": "editais_orgao_contratante",
                "ordering": ["sigla", "nome"],
            },
        ),
        migrations.CreateModel(
            name="Certame",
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
                ("codigo", models.CharField(max_length=40, unique=True)),
                ("slug", models.SlugField(max_length=120, unique=True)),
                ("titulo", models.CharField(max_length=255)),
                ("numero_edital", models.CharField(max_length=40)),
                ("versao_vigente", models.PositiveIntegerField(default=1)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("RASCUNHO", "Rascunho"),
                            ("PUBLICADO", "Publicado"),
                            ("INSCRICOES_ABERTAS", "Inscrições Abertas"),
                            ("EM_AVALIACAO", "Em Avaliação"),
                            ("HOMOLOGADO", "Homologado"),
                            ("EM_CONVOCACAO", "Em Convocação"),
                            ("ENCERRADO", "Encerrado"),
                            ("SUSPENSO", "Suspenso"),
                            ("ANULADO", "Anulado"),
                        ],
                        db_index=True,
                        default="RASCUNHO",
                        max_length=32,
                    ),
                ),
                ("edital_pdf_key", models.CharField(blank=True, default="", max_length=255)),
                ("edital_pdf_sha256", models.CharField(blank=True, default="", max_length=64)),
                (
                    "regras_desempate",
                    models.JSONField(default=apps.editais.models.default_tiebreak_config),
                ),
                ("pesos_avaliacao", models.JSONField(blank=True, default=dict)),
                ("validade_meses", models.PositiveSmallIntegerField(default=24)),
                ("elaborado_por_id", models.CharField(max_length=64)),
                ("homologado_por_id", models.CharField(blank=True, default="", max_length=64)),
                ("publicado_em", models.DateTimeField(blank=True, null=True)),
                ("homologado_em", models.DateTimeField(blank=True, null=True)),
                (
                    "orgao",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="certames",
                        to="editais.orgaocontratante",
                    ),
                ),
            ],
            options={
                "db_table": "editais_certame",
                "ordering": ["-created_at"],
            },
        ),
        migrations.CreateModel(
            name="Cargo",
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
                ("codigo", models.CharField(max_length=32)),
                ("nome", models.CharField(max_length=200)),
                ("escolaridade", models.CharField(max_length=120)),
                (
                    "remuneracao_inicial",
                    models.DecimalField(
                        decimal_places=2,
                        default=Decimal("0.00"),
                        max_digits=12,
                    ),
                ),
                (
                    "taxa_inscricao",
                    models.DecimalField(
                        decimal_places=2,
                        default=Decimal("0.00"),
                        max_digits=10,
                    ),
                ),
                ("vagas_imediatas", models.PositiveIntegerField(default=0)),
                ("cadastro_reserva", models.PositiveIntegerField(default=0)),
                (
                    "certame",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="cargos",
                        to="editais.certame",
                    ),
                ),
            ],
            options={
                "db_table": "editais_cargo",
                "constraints": [
                    models.UniqueConstraint(
                        fields=("certame", "codigo"),
                        name="uniq_cargo_por_certame",
                    ),
                    models.CheckConstraint(
                        condition=models.Q(
                            ("taxa_inscricao__gte", Decimal("0.00")),
                            ("remuneracao_inicial__gte", Decimal("0.00")),
                        ),
                        name="chk_cargo_valores_nao_negativos",
                    ),
                ],
            },
        ),
        migrations.CreateModel(
            name="EtapaCronograma",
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
                ("codigo_etapa", models.CharField(db_index=True, max_length=64)),
                ("titulo", models.CharField(max_length=200)),
                ("inicio_em", models.DateTimeField(db_index=True)),
                ("fim_em", models.DateTimeField(db_index=True)),
                ("publicada", models.BooleanField(default=True)),
                (
                    "certame",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="cronograma",
                        to="editais.certame",
                    ),
                ),
                (
                    "superseded_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="versoes_anteriores",
                        to="editais.etapacronograma",
                    ),
                ),
            ],
            options={
                "db_table": "editais_etapa_cronograma",
                "ordering": ["inicio_em"],
                "constraints": [
                    models.CheckConstraint(
                        condition=models.Q(("inicio_em__lt", models.F("fim_em"))),
                        name="chk_cronograma_inicio_antes_do_fim",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="ReservaVaga",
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
                    "modalidade",
                    models.CharField(
                        choices=[
                            ("AC", "Ampla Concorrência"),
                            ("PCD", "Pessoa com Deficiência (PcD)"),
                            ("PPP", "Pretos e Pardos (Cota Étnico-Racial)"),
                            ("INDIGENA", "Indígenas"),
                            ("QUILOMBOLA", "Quilombolas"),
                            ("OUTRA", "Outra Ação Afirmativa Legal"),
                        ],
                        max_length=20,
                    ),
                ),
                ("quantidade_vagas", models.PositiveIntegerField(default=0)),
                (
                    "percentual_aplicado",
                    models.DecimalField(
                        decimal_places=2,
                        default=Decimal("0.00"),
                        max_digits=5,
                    ),
                ),
                ("ordem_alternancia", models.JSONField(blank=True, default=list)),
                (
                    "cargo",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="reservas_vagas",
                        to="editais.cargo",
                    ),
                ),
            ],
            options={
                "db_table": "editais_reserva_vaga",
                "constraints": [
                    models.UniqueConstraint(
                        fields=("cargo", "modalidade"),
                        name="uniq_modalidade_por_cargo",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="Retificacao",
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
                ("numero_sequencial", models.PositiveIntegerField()),
                ("resumo_publico", models.CharField(max_length=255)),
                ("fundamentacao", models.TextField()),
                ("pdf_storage_key", models.CharField(max_length=255)),
                ("pdf_sha256", models.CharField(max_length=64)),
                ("before_pdf_sha256", models.CharField(max_length=64)),
                ("diff_normativo", models.JSONField(blank=True, default=dict)),
                ("elaborado_por_id", models.CharField(max_length=64)),
                ("homologado_por_id", models.CharField(max_length=64)),
                (
                    "publicada_em",
                    models.DateTimeField(default=django.utils.timezone.now, editable=False),
                ),
                (
                    "certame",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="retificacoes",
                        to="editais.certame",
                    ),
                ),
            ],
            options={
                "db_table": "editais_retificacao",
                "ordering": ["numero_sequencial"],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("certame", "numero_sequencial"),
                        name="uniq_retificacao_sequencial_por_certame",
                    )
                ],
            },
        ),
    ]
