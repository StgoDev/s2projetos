from django.contrib import admin

from apps.avaliacao.models import (
    AvaliacaoCegaItem,
    BlindEnvelopeMap,
    ClassificationSnapshot,
    ClassificationSnapshotRow,
    FolhaRespostaObjetiva,
    GabaritoOficial,
    ParecerComissaoEspecial,
)


@admin.register(GabaritoOficial)
class GabaritoOficialAdmin(admin.ModelAdmin):
    list_display = ("cargo", "versao", "elaborado_por_id", "homologado_por_id", "publicado_em")
    readonly_fields = [f.name for f in GabaritoOficial._meta.fields]


@admin.register(FolhaRespostaObjetiva)
class FolhaRespostaObjetivaAdmin(admin.ModelAdmin):
    list_display = ("inscricao", "presente", "leitura_sha256")


@admin.register(BlindEnvelopeMap)
class BlindEnvelopeMapAdmin(admin.ModelAdmin):
    list_display = ("codigo_anonimo", "cargo", "aberto", "aberto_em")
    list_filter = ("aberto",)


@admin.register(AvaliacaoCegaItem)
class AvaliacaoCegaItemAdmin(admin.ModelAdmin):
    list_display = ("codigo_anonimo", "cargo", "nota_discursiva", "nota_titulos", "avaliador_id")


@admin.register(ParecerComissaoEspecial)
class ParecerComissaoEspecialAdmin(admin.ModelAdmin):
    list_display = ("inscricao", "tipo_comissao", "status", "eliminado_por_fraude")
    list_filter = ("tipo_comissao", "status")


@admin.register(ClassificationSnapshot)
class ClassificationSnapshotAdmin(admin.ModelAdmin):
    list_display = ("cargo", "tipo", "edital_versao", "snapshot_sha256", "created_at")
    readonly_fields = [f.name for f in ClassificationSnapshot._meta.fields]


@admin.register(ClassificationSnapshotRow)
class ClassificationSnapshotRowAdmin(admin.ModelAdmin):
    list_display = ("snapshot", "posicao_ac", "candidato_nome", "cpf_mascarado", "nota_final")
    readonly_fields = [f.name for f in ClassificationSnapshotRow._meta.fields]
