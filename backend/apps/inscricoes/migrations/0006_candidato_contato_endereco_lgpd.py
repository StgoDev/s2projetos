from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("inscricoes", "0005_inscricao_uniq_active_only"),
    ]

    operations = [
        migrations.AddField(
            model_name="candidatoprofile",
            name="telefone_principal_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="telefone_secundario_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="cep_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="endereco_logradouro_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="endereco_numero_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="endereco_complemento_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="endereco_bairro_encrypted",
            field=models.TextField(blank=True, default="", editable=False),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="endereco_cidade",
            field=models.CharField(blank=True, default="", max_length=120),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="endereco_uf",
            field=models.CharField(blank=True, default="", max_length=2),
        ),
        migrations.AddField(
            model_name="candidatoprofile",
            name="contato_endereco_atualizado_em",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
