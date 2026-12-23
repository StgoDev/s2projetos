from django.contrib import admin

from apps.editais.models import (
    Cargo,
    Certame,
    EtapaCronograma,
    OrgaoContratante,
    ReservaVaga,
    Retificacao,
)


@admin.register(OrgaoContratante)
class OrgaoContratanteAdmin(admin.ModelAdmin):
    list_display = ("sigla", "nome", "cnpj", "uf", "esfera", "ativo")
    list_filter = ("esfera", "uf", "ativo")
    search_fields = ("sigla", "nome", "cnpj")


@admin.register(Certame)
class CertameAdmin(admin.ModelAdmin):
    list_display = ("codigo", "titulo", "orgao", "status", "versao_vigente", "publicado_em")
    list_filter = ("status", "orgao__esfera")
    search_fields = ("codigo", "slug", "titulo", "edital_pdf_sha256")


@admin.register(Cargo)
class CargoAdmin(admin.ModelAdmin):
    list_display = (
        "codigo",
        "nome",
        "certame",
        "vagas_imediatas",
        "cadastro_reserva",
        "taxa_inscricao",
    )
    list_filter = ("certame",)
    search_fields = ("codigo", "nome")


@admin.register(ReservaVaga)
class ReservaVagaAdmin(admin.ModelAdmin):
    list_display = ("cargo", "modalidade", "quantidade_vagas", "percentual_aplicado")
    list_filter = ("modalidade",)


@admin.register(EtapaCronograma)
class EtapaCronogramaAdmin(admin.ModelAdmin):
    list_display = ("certame", "codigo_etapa", "titulo", "inicio_em", "fim_em", "publicada")
    list_filter = ("codigo_etapa", "publicada")


@admin.register(Retificacao)
class RetificacaoAdmin(admin.ModelAdmin):
    list_display = ("certame", "numero_sequencial", "resumo_publico", "pdf_sha256", "publicada_em")
    readonly_fields = [f.name for f in Retificacao._meta.fields]

    def has_delete_permission(self, request, obj=None):
        return False
