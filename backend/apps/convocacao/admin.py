from django.contrib import admin

from apps.convocacao.models import ItemConvocacao, LoteConvocacao


@admin.register(LoteConvocacao)
class LoteConvocacaoAdmin(admin.ModelAdmin):
    list_display = (
        "numero_edital_convocacao",
        "cargo",
        "quantidade_vagas",
        "prazo_apresentacao_em",
        "export_rh_sha256",
    )


@admin.register(ItemConvocacao)
class ItemConvocacaoAdmin(admin.ModelAdmin):
    list_display = (
        "numero_vaga_global",
        "lote",
        "origem_vaga_legal",
        "lista_efetiva_utilizada",
        "status",
    )
    list_filter = ("status", "origem_vaga_legal", "lista_efetiva_utilizada")
