"""Adiciona controle de visibilidade externa (contingência e prévia SSR) em Certame."""

from django.db import migrations, models


def ajustar_visibilidade_inicial_rascunhos(apps, schema_editor):
    Certame = apps.get_model("editais", "Certame")
    Certame.objects.filter(status="RASCUNHO").update(
        visivel_externamente=False,
        ocultado_motivo="Aguardando conferência no SSR Público e liberação externa.",
    )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("editais", "0003_certame_edicao_historico"),
    ]

    operations = [
        migrations.AddField(
            model_name="certame",
            name="visivel_externamente",
            field=models.BooleanField(db_index=True, default=True),
        ),
        migrations.AddField(
            model_name="certame",
            name="ocultado_motivo",
            field=models.CharField(blank=True, default="", max_length=280),
        ),
        migrations.AddField(
            model_name="certame",
            name="ocultado_em",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="certame",
            name="ocultado_por_id",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AlterField(
            model_name="certameedicaohistorico",
            name="tipo_evento",
            field=models.CharField(
                choices=[
                    ("CRIACAO_RASCUNHO", "Criação Inicial do Rascunho"),
                    ("EDICAO_RASCUNHO", "Edição em Rascunho"),
                    (
                        "EDICAO_PUBLICADO_VERSIONADA",
                        "Edição Versionada de Edital Publicado",
                    ),
                    ("ALTERACAO_CRONOGRAMA", "Alteração de Janela do Cronograma"),
                    ("TRANSICAO_STATUS", "Mudança de Status / Homologação"),
                    (
                        "ALTERACAO_VISIBILIDADE_EXTERNA",
                        "Liberação ou Retirada da Visualização Externa",
                    ),
                    ("RETIFICACAO_FORMAL", "Publicação de Retificação"),
                ],
                db_index=True,
                max_length=40,
            ),
        ),
        migrations.RunPython(ajustar_visibilidade_inicial_rascunhos, noop_reverse),
    ]
