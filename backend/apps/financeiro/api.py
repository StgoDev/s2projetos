"""Endpoints de webhook financeiro idempotente e resumo contábil por certame."""

from decimal import Decimal

from django.http import HttpRequest
from ninja import Router, Schema

from apps.financeiro.models import processar_webhook_pagamento

router = Router(tags=["Financeiro"])


class PaymentWebhookIn(Schema):
    provedor: str
    evento_id: str
    nosso_numero: str
    valor_pago: Decimal


@router.post("/webhooks/pagamento", auth=None)
def receber_webhook_pagamento(request: HttpRequest, payload: PaymentWebhookIn):
    signature = request.headers.get("X-Webhook-Signature", "")
    return processar_webhook_pagamento(
        provedor=payload.provedor,
        evento_id=payload.evento_id,
        nosso_numero=payload.nosso_numero,
        valor_pago=payload.valor_pago,
        raw_body=request.body,
        received_signature=signature,
    )
