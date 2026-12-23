from django.contrib import admin

from apps.financeiro.models import Cobranca, SolicitacaoEstorno, TransacaoGateway


@admin.register(Cobranca)
class CobrancaAdmin(admin.ModelAdmin):
    list_display = ("nosso_numero", "inscricao", "metodo", "valor_nominal", "valor_pago", "status")
    list_filter = ("status", "metodo")
    search_fields = ("nosso_numero", "txid_pix")


@admin.register(TransacaoGateway)
class TransacaoGatewayAdmin(admin.ModelAdmin):
    list_display = ("provedor", "evento_externo_id", "cobranca", "valor_liquido", "processado_em")
    readonly_fields = [f.name for f in TransacaoGateway._meta.fields]


@admin.register(SolicitacaoEstorno)
class SolicitacaoEstornoAdmin(admin.ModelAdmin):
    list_display = ("cobranca", "valor_estorno", "status", "solicitado_por_id")
    list_filter = ("status",)
