from django.contrib import admin

from apps.inscricoes.models import (
    AtendimentoEspecializado,
    CandidatoProfile,
    DocumentoCandidato,
    Inscricao,
    SolicitacaoIsencao,
)


@admin.register(CandidatoProfile)
class CandidatoProfileAdmin(admin.ModelAdmin):
    list_display = ("nome_completo", "cpf_mascarado", "data_nascimento", "anonymized_at")
    search_fields = ("nome_completo", "cpf_mascarado")


@admin.register(Inscricao)
class InscricaoAdmin(admin.ModelAdmin):
    list_display = ("protocolo", "certame", "cargo", "modalidade_solicitada", "status")
    list_filter = ("status", "modalidade_solicitada")
    search_fields = ("protocolo",)


@admin.register(SolicitacaoIsencao)
class SolicitacaoIsencaoAdmin(admin.ModelAdmin):
    list_display = ("inscricao", "hipotese_legal", "status", "analisado_em")
    list_filter = ("status",)


@admin.register(AtendimentoEspecializado)
class AtendimentoEspecializadoAdmin(admin.ModelAdmin):
    list_display = ("inscricao", "tipo_recurso", "status")
    list_filter = ("status",)


@admin.register(DocumentoCandidato)
class DocumentoCandidatoAdmin(admin.ModelAdmin):
    list_display = ("inscricao", "categoria", "eh_dado_sensivel", "tamanho_bytes", "arquivo_sha256")
    list_filter = ("categoria", "eh_dado_sensivel")
