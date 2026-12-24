"""Adiciona a opção COMPROVANTE_PAGAMENTO em CategoriaDocumento."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("inscricoes", "0003_candidato_verificacao_foto_documento"),
    ]

    operations = [
        migrations.AlterField(
            model_name="documentocandidato",
            name="categoria",
            field=models.CharField(
                choices=[
                    ("COMPROVANTE_PAGAMENTO", "Comprovante de Pagamento da Taxa"),
                    ("IDENTIDADE", "Documento Civil de Identificação"),
                    ("ISENCAO_CADUNICO", "Comprovante de Isenção / CadÚnico"),
                    ("LAUDO_MEDICO_PCD", "Laudo Médico Biopsicossocial (PcD)"),
                    ("HETEROIDENTIFICACAO", "Mídia de Heteroidentificação"),
                    ("TITULOS", "Comprovante de Prova de Títulos"),
                    ("RECURSO", "Anexo Fundamentado de Recurso"),
                ],
                max_length=32,
            ),
        ),
    ]
