from django.contrib import admin

from apps.recursos.models import RecursoAdministrativo


@admin.register(RecursoAdministrativo)
class RecursoAdministrativoAdmin(admin.ModelAdmin):
    list_display = ("protocolo", "fase", "questao_referencia", "status", "protocolado_em")
    list_filter = ("fase", "status")
    search_fields = ("protocolo", "codigo_anonimo_recurso")
