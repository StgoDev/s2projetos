"""Adiciona `ultimo_editor_id` em Certame e cria tabela imutável `CertameEdicaoHistorico`."""

import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("editais", "0002_pdf_first_certame_cargo_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="certame",
            name="ultimo_editor_id",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.CreateModel(
            name="CertameEdicaoHistorico",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                ("numero_revisao", models.PositiveIntegerField()),
                (
                    "tipo_evento",
                    models.CharField(
                        choices=[
                            ("CRIACAO_RASCUNHO", "Criação Inicial do Rascunho"),
                            ("EDICAO_RASCUNHO", "Edição em Rascunho"),
                            (
                                "EDICAO_PUBLICADO_VERSIONADA",
                                "Edição Versionada de Edital Publicado",
                            ),
                            ("ALTERACAO_CRONOGRAMA", "Alteração de Janela do Cronograma"),
                            ("TRANSICAO_STATUS", "Mudança de Status / Homologação"),
                            ("RETIFICACAO_FORMAL", "Publicação de Retificação"),
                        ],
                        db_index=True,
                        max_length=40,
                    ),
                ),
                ("actor_id", models.CharField(db_index=True, editable=False, max_length=64)),
                ("actor_role", models.CharField(editable=False, max_length=64)),
                (
                    "occurred_at",
                    models.DateTimeField(
                        db_index=True,
                        default=django.utils.timezone.now,
                        editable=False,
                    ),
                ),
                ("motivo", models.TextField(blank=True, default="", editable=False)),
                ("status_no_momento", models.CharField(editable=False, max_length=32)),
                ("versao_antes", models.PositiveIntegerField(default=1, editable=False)),
                ("versao_depois", models.PositiveIntegerField(default=1, editable=False)),
                (
                    "before_pdf_sha256",
                    models.CharField(blank=True, default="", editable=False, max_length=64),
                ),
                (
                    "after_pdf_sha256",
                    models.CharField(blank=True, default="", editable=False, max_length=64),
                ),
                ("before_snapshot", models.JSONField(blank=True, default=dict, editable=False)),
                ("after_snapshot", models.JSONField(blank=True, default=dict, editable=False)),
                ("diff_campos", models.JSONField(blank=True, default=list, editable=False)),
                (
                    "audit_entry_hash",
                    models.CharField(blank=True, default="", editable=False, max_length=64),
                ),
                (
                    "certame",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="historico_edicoes",
                        to="editais.certame",
                    ),
                ),
            ],
            options={
                "db_table": "editais_certame_edicao_historico",
                "ordering": ["-numero_revisao"],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("certame", "numero_revisao"),
                        name="uniq_revisao_historico_por_certame",
                    ),
                ],
            },
        ),
    ]
