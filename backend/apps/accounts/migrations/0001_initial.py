import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="RoleAssignment",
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
                    "role",
                    models.CharField(
                        choices=[
                            ("CANDIDATO", "Candidato"),
                            ("AVALIADOR", "Avaliador (Correção às Cegas)"),
                            ("COMISSAO_COTAS", "Comissão de Heteroidentificação / Cotas"),
                            ("PERICIA_PCD", "Comissão Biopsicossocial / Perícia PcD"),
                            ("GESTOR_EDITAL", "Gestor de Edital"),
                            ("HOMOLOGADOR", "Homologador de Publicações e Resultados"),
                            ("FINANCEIRO", "Financeiro e Arrecadação"),
                            ("RH_ORGAO", "RH do Órgão Contratante"),
                            ("AUDITOR_CONTROLE_INTERNO", "Auditoria e Controle Interno"),
                        ],
                        db_index=True,
                        max_length=40,
                    ),
                ),
                ("certame_scope_id", models.UUIDField(blank=True, db_index=True, null=True)),
                ("orgao_scope_id", models.UUIDField(blank=True, db_index=True, null=True)),
                ("mfa_enforced", models.BooleanField(default=True)),
                ("assigned_by_id", models.CharField(max_length=64)),
                ("active", models.BooleanField(db_index=True, default=True)),
                (
                    "user",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="role_assignments",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "db_table": "accounts_role_assignment",
                "constraints": [
                    models.UniqueConstraint(
                        fields=("user", "role", "certame_scope_id", "orgao_scope_id"),
                        name="uniq_role_assignment_scope",
                    )
                ],
            },
        ),
    ]
