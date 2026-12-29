"""Cadastra idempotentemente o Aviso Oficial sobre o Processo Seletivo Simplificado
da Prefeitura Municipal de Buriti dos Lopes-PI como notícia oficial na vitrine."""

from django.db import migrations, models
from django.utils import timezone

AVISO_SLUG = "aviso-oficial-processo-seletivo-buriti-dos-lopes-pi"

CONTEUDO_AVISO_OFICIAL = (
    "AVISO OFICIAL\n\n"
    "A S2 PROJETOS E SERVICOS LTDA informa aos interessados que o Edital referente ao "
    "Processo Seletivo Simplificado da Prefeitura Municipal de Buriti dos Lopes-PI, cujas "
    "informações foram disponibilizadas preliminarmente no ambiente eletrônico institucional, "
    "ainda não foi objeto de publicação oficial.\n\n"
    "Esclarece-se que a referida disponibilização ocorreu exclusivamente em caráter de teste e "
    "verificação operacional do sistema, não constituindo ato formal de publicação do "
    "instrumento convocatório.\n\n"
    "Informa-se, ainda, que a publicação oficial do Edital ocorrerá brevemente, por meio dos "
    "canais institucionais competentes, devendo os interessados considerar, para todos os fins, "
    "as informações e disposições constantes da versão oficialmente publicada.\n\n"
    "S2 PROJETOS E SERVICOS LTDA"
)


def criar_aviso_oficial_inicial(apps, schema_editor):
    Configuracao = apps.get_model("marketing", "ConfiguracaoInstitucionalMarketing")
    Publicacao = apps.get_model("marketing", "PublicacaoMarketing")

    cfg, _ = Configuracao.objects.get_or_create(singleton_key="OFICIAL")
    if cfg.razao_social == "S2 Projetos e Consultoria em Seleções Públicas":
        cfg.razao_social = "S2 PROJETOS E SERVICOS LTDA"
        cfg.save(update_fields=["razao_social", "updated_at"])

    if not Publicacao.objects.filter(slug=AVISO_SLUG).exists():
        Publicacao.objects.create(
            titulo=(
                "Aviso Oficial — Processo Seletivo Simplificado da Prefeitura Municipal de "
                "Buriti dos Lopes-PI"
            ),
            slug=AVISO_SLUG,
            categoria="COMUNICADO_OFICIAL",
            selo_editorial="AVISO OFICIAL",
            resumo_hero=(
                "A S2 PROJETOS E SERVICOS LTDA informa que a disponibilização preliminar de "
                "dados do Processo Seletivo Simplificado de Buriti dos Lopes-PI ocorreu "
                "exclusivamente em caráter de teste operacional, ocorrendo a publicação "
                "oficial brevemente."
            ),
            conteudo_completo=CONTEUDO_AVISO_OFICIAL,
            posicao_vitrine="HERO_NOTICIA",
            cta_texto="Ler Aviso Oficial Completo",
            cta_url=f"/noticias/{AVISO_SLUG}",
            utm_campaign="aviso_oficial_buriti_2027",
            ordem_prioridade=1,
            visivel_externamente=True,
            publicar_em=timezone.now(),
            criado_por_id="system:marketing_seed",
            atualizado_por_id="system:marketing_seed",
        )


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0001_initial"),
    ]

    operations = [
        migrations.AlterField(
            model_name="configuracaoinstitucionalmarketing",
            name="razao_social",
            field=models.CharField(
                default="S2 PROJETOS E SERVICOS LTDA",
                max_length=180,
            ),
        ),
        migrations.RunPython(criar_aviso_oficial_inicial, migrations.RunPython.noop),
    ]
