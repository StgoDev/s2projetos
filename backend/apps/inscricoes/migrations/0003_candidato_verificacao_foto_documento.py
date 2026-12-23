"""Adiciona campos de verificação (foto privada e documento com foto) em CandidatoProfile."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("inscricoes", "0002_remove_candidatoprofile_exercicio_funcao_jurado"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidatoprofile",
            name="doc_identidade_content_type",
            field=models.CharField(blank=True, default="", editable=False, max_length=64),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="doc_identidade_sha256",
            field=models.CharField(blank=True, default="", editable=False, max_length=64),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="doc_identidade_storage_key",
            field=models.CharField(blank=True, default="", editable=False, max_length=255),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="doc_identidade_tipo",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="foto_content_type",
            field=models.CharField(blank=True, default="", editable=False, max_length=64),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="foto_sha256",
            field=models.CharField(blank=True, default="", editable=False, max_length=64),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="foto_storage_key",
            field=models.CharField(blank=True, default="", editable=False, max_length=255),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="verificado_em",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
