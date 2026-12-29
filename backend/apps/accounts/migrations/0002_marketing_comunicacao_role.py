"""Adiciona o papel RBAC MARKETING_COMUNICACAO em RoleAssignment."""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
    ]

    operations = [
        migrations.AlterField(
            model_name="roleassignment",
            name="role",
            field=models.CharField(
                choices=[
                    ("CANDIDATO", "Candidato"),
                    ("AVALIADOR", "Avaliador (Correção às Cegas)"),
                    ("COMISSAO_COTAS", "Comissão de Heteroidentificação / Cotas"),
                    ("PERICIA_PCD", "Comissão Biopsicossocial / Perícia PcD"),
                    ("GESTOR_EDITAL", "Gestor de Edital"),
                    ("HOMOLOGADOR", "Homologador de Publicações e Resultados"),
                    ("FINANCEIRO", "Financeiro e Arrecadação"),
                    ("RH_ORGAO", "RH do Órgão Contratante"),
                    ("MARKETING_COMUNICACAO", "Marketing e Comunicação Institucional"),
                    ("AUDITOR_CONTROLE_INTERNO", "Auditoria e Controle Interno"),
                ],
                db_index=True,
                max_length=40,
            ),
        ),
    ]
