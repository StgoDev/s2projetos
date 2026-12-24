"""Adiciona campos de observação e operador na conciliação manual de Cobranca."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("financeiro", "0002_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="cobranca",
            name="conciliado_por_id",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="cobranca",
            name="observacao_conciliacao",
            field=models.CharField(blank=True, default="", max_length=280),
        ),
    ]
