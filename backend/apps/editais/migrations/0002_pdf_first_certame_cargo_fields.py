"""Adiciona metadados PDF-First em Certame e carga horária/CR em Cargo."""

from django.db import migrations, models

import apps.editais.models


class Migration(migrations.Migration):
    dependencies = [
        ("editais", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="certame",
            name="contato_oficial_email",
            field=models.EmailField(blank=True, default="", max_length=254),
        ),
        migrations.AddField(
            model_name="certame",
            name="exige_titulos_na_inscricao",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="certame",
            name="metodos_pagamento_aceitos",
            field=models.JSONField(
                blank=True,
                default=apps.editais.models.default_payment_methods,
            ),
        ),
        migrations.AddField(
            model_name="certame",
            name="modalidade_certame",
            field=models.CharField(
                choices=[
                    ("CONCURSO_PUBLICO", "Concurso Público Efetivo"),
                    ("PROCESSO_SELETIVO_SIMPLIFICADO", "Processo Seletivo Simplificado"),
                ],
                default="CONCURSO_PUBLICO",
                max_length=40,
            ),
        ),
        migrations.AddField(
            model_name="cargo",
            name="carga_horaria",
            field=models.CharField(default="40h", max_length=32),
        ),
        migrations.AddField(
            model_name="cargo",
            name="possui_cadastro_reserva",
            field=models.BooleanField(default=True),
        ),
        migrations.AlterField(
            model_name="cargo",
            name="escolaridade",
            field=models.CharField(max_length=255),
        ),
    ]
