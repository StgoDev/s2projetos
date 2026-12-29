"""Adiciona campos 100% opcionais de imagem de compartilhamento social (OpenGraph / UTM)
em `PublicacaoMarketing`."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0002_seed_aviso_oficial_buriti_dos_lopes"),
    ]

    operations = [
        migrations.AddField(
            model_name="publicacaomarketing",
            name="imagem_social_key",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="publicacaomarketing",
            name="imagem_social_sha256",
            field=models.CharField(
                blank=True,
                db_index=True,
                default="",
                max_length=64,
            ),
        ),
        migrations.AddField(
            model_name="publicacaomarketing",
            name="imagem_social_mime",
            field=models.CharField(blank=True, default="", max_length=32),
        ),
        migrations.AddField(
            model_name="publicacaomarketing",
            name="imagem_social_alt",
            field=models.CharField(blank=True, default="", max_length=180),
        ),
    ]
