from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("inscricoes", "0001_initial"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="candidatoprofile",
            name="exercicio_funcao_jurado",
        ),
    ]
