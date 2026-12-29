"""Torna `uniq_candidato_cargo_no_certame` parcial (`archived_at IS NULL`) para permitir
nova inscrição regular após arquivamento administrativo auditado."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("inscricoes", "0004_categoria_comprovante_pagamento"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="inscricao",
            name="uniq_candidato_cargo_no_certame",
        ),
        migrations.AddConstraint(
            model_name="inscricao",
            constraint=models.UniqueConstraint(
                condition=models.Q(("archived_at__isnull", True)),
                fields=("certame", "cargo", "candidato"),
                name="uniq_candidato_cargo_no_certame",
            ),
        ),
    ]
