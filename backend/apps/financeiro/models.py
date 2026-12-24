"""Módulo 4 (`financeiro`): Cobranças, Webhooks Idempotentes com HMAC e Estornos."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from decimal import Decimal

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import IntegrityError, models, transaction
from django.db.models import Q, Sum
from django.utils import timezone

from apps.core_audit.models import AuditLogEntry, IdempotencyLedger, SoftArchiveAuditModel
from apps.inscricoes.models import (
    CategoriaDocumento,
    DocumentoCandidato,
    Inscricao,
    InscricaoStatus,
)


class MetodoPagamento(models.TextChoices):
    PIX = "PIX", "PIX Cobrança"
    BOLETO = "BOLETO", "Boleto Registrado"
    GRU = "GRU", "Guia de Recolhimento da União (PagTesouro)"


class StatusCobranca(models.TextChoices):
    PENDENTE = "PENDENTE", "Pendente"
    PAGA = "PAGA", "Paga / Conciliada"
    EXPIRADA = "EXPIRADA", "Expirada"
    CANCELADA = "CANCELADA", "Cancelada"
    ESTORNADA = "ESTORNADA", "Estornada"


class Cobranca(SoftArchiveAuditModel):
    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="cobrancas",
    )
    nosso_numero = models.CharField(max_length=64, unique=True)
    txid_pix = models.CharField(max_length=64, blank=True, default="", db_index=True)
    metodo = models.CharField(max_length=16, choices=MetodoPagamento.choices)
    valor_nominal = models.DecimalField(max_digits=10, decimal_places=2)
    valor_pago = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    vencimento_em = models.DateTimeField()
    pago_em = models.DateTimeField(null=True, blank=True)
    status = models.CharField(
        max_length=20,
        choices=StatusCobranca.choices,
        default=StatusCobranca.PENDENTE,
        db_index=True,
    )
    observacao_conciliacao = models.CharField(max_length=280, blank=True, default="")
    conciliado_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "financeiro_cobranca"
        constraints = [
            models.CheckConstraint(
                condition=Q(valor_nominal__gt=Decimal("0.00"))
                & Q(valor_pago__gte=Decimal("0.00")),
                name="chk_cobranca_valores_positivos",
            ),
        ]


class TransacaoGateway(SoftArchiveAuditModel):
    cobranca = models.ForeignKey(
        Cobranca,
        on_delete=models.PROTECT,
        related_name="transacoes_gateway",
    )
    provedor = models.CharField(max_length=40)
    evento_externo_id = models.CharField(max_length=100, unique=True)
    valor_liquido = models.DecimalField(max_digits=10, decimal_places=2)
    payload_sha256 = models.CharField(max_length=64)
    processado_em = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "financeiro_transacao_gateway"


class StatusEstorno(models.TextChoices):
    SOLICITADO = "SOLICITADO", "Solicitado"
    APROVADO = "APROVADO", "Aprovado"
    EFETIVADO = "EFETIVADO", "Efetivado"
    INDEFERIDO = "INDEFERIDO", "Indeferido"


class SolicitacaoEstorno(SoftArchiveAuditModel):
    cobranca = models.ForeignKey(
        Cobranca,
        on_delete=models.PROTECT,
        related_name="solicitacoes_estorno",
    )
    motivo = models.CharField(max_length=200)
    valor_estorno = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(
        max_length=20,
        choices=StatusEstorno.choices,
        default=StatusEstorno.SOLICITADO,
    )
    solicitado_por_id = models.CharField(max_length=64)
    aprovado_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "financeiro_solicitacao_estorno"


def compute_webhook_hmac(raw_body: bytes) -> str:
    secret = os.environ.get(
        "PAYMENT_WEBHOOK_HMAC_SECRET",
        "dev-webhook-hmac-secret-change-me",
    ).encode("utf-8")
    return hmac.new(secret, raw_body, hashlib.sha256).hexdigest()


def verify_webhook_signature(*, raw_body: bytes, received_signature: str) -> None:
    expected = compute_webhook_hmac(raw_body)
    if not received_signature or not hmac.compare_digest(expected, received_signature.strip()):
        raise PermissionDenied("Assinatura criptográfica HMAC do webhook financeiro inválida.")


def processar_webhook_pagamento(
    *,
    provedor: str,
    evento_id: str,
    nosso_numero: str,
    valor_pago: Decimal,
    raw_body: bytes,
    received_signature: str,
    correlation_id: str = "",
) -> dict[str, str | bool]:
    """Processa webhook PIX/Boleto/GRU com HMAC + IdempotencyLedger + select_for_update()."""
    verify_webhook_signature(raw_body=raw_body, received_signature=received_signature)
    if valor_pago <= Decimal("0.00"):
        raise ValidationError("Valor pago no webhook deve ser estritamente positivo.")

    idem_key = f"{provedor.lower().strip()}:{evento_id.strip()}"
    payload_hash = hashlib.sha256(raw_body).hexdigest()

    try:
        with transaction.atomic():
            IdempotencyLedger.objects.create(
                idempotency_key=idem_key,
                scope="payment_webhook",
                payload_sha256=payload_hash,
            )

            cobranca = Cobranca.objects.select_for_update().get(nosso_numero=nosso_numero)
            inscricao = Inscricao.objects.select_for_update().get(pk=cobranca.inscricao_id)

            if valor_pago < cobranca.valor_nominal:
                raise ValidationError("Pagamento parcial abaixo do valor nominal do edital.")

            TransacaoGateway.objects.create(
                cobranca=cobranca,
                provedor=provedor,
                evento_externo_id=evento_id,
                valor_liquido=valor_pago,
                payload_sha256=payload_hash,
            )

            if cobranca.status != StatusCobranca.PAGA:
                cobranca.status = StatusCobranca.PAGA
                cobranca.valor_pago = valor_pago
                cobranca.pago_em = timezone.now()
                cobranca.save(update_fields=["status", "valor_pago", "pago_em", "updated_at"])

            if inscricao.status == InscricaoStatus.AGUARDANDO_PAGAMENTO:
                inscricao.status = InscricaoStatus.CONFIRMADA
                inscricao.save(update_fields=["status", "updated_at"])

            AuditLogEntry.objects.create(
                actor_id=f"webhook:{provedor}",
                actor_role="PAYMENT_GATEWAY",
                action="PAYMENT_CONFIRMED",
                entity_type="Cobranca",
                entity_id=str(cobranca.pk),
                correlation_id=correlation_id,
                after_hash=payload_hash,
                diff_payload={
                    "nosso_numero": nosso_numero,
                    "evento_id": evento_id,
                    "valor_pago": str(valor_pago),
                    "inscricao_id": str(inscricao.pk),
                    "inscricao_status": inscricao.status,
                },
            )
            return {"duplicate": False, "status": "confirmed", "idempotency_key": idem_key}
    except IntegrityError:
        return {"duplicate": True, "status": "already_processed", "idempotency_key": idem_key}


def consolidar_arrecadacao_certame(certame_id) -> dict[str, str | int]:
    """Relatório financeiro segregado por certame em aritmética Decimal."""
    qs = Cobranca.objects.filter(inscricao__certame_id=certame_id, archived_at__isnull=True)
    pagas = qs.filter(status=StatusCobranca.PAGA)
    total = pagas.aggregate(soma=Sum("valor_pago"))["soma"] or Decimal("0.00")
    return {
        "certame_id": str(certame_id),
        "total_cobrancas": qs.count(),
        "cobrancas_pagas": pagas.count(),
        "total_arrecadado": str(total.quantize(Decimal("0.01"))),
    }


def serialize_webhook_payload(data: dict) -> bytes:
    return json.dumps(data, sort_keys=True, separators=(",", ":")).encode("utf-8")


@transaction.atomic
def decidir_comprovante_pagamento_manual(
    *,
    inscricao_id,
    aprovar: bool,
    observacao: str,
    actor_id: str,
    actor_role: str,
) -> dict[str, str]:
    """Efetua baixa financeira auditada ou recusa de comprovante sob lock transacional."""
    inscricao = Inscricao.objects.select_for_update().get(
        pk=inscricao_id,
        archived_at__isnull=True,
    )
    cobranca = (
        Cobranca.objects.select_for_update()
        .filter(inscricao=inscricao, archived_at__isnull=True)
        .order_by("-created_at")
        .first()
    )
    if cobranca is None:
        raise ValidationError("Não há cobrança vinculada a esta inscrição.")

    comprovantes_ativos = list(
        DocumentoCandidato.objects.select_for_update()
        .filter(
            inscricao=inscricao,
            categoria=CategoriaDocumento.COMPROVANTE_PAGAMENTO,
            archived_at__isnull=True,
        )
        .order_by("-created_at")
    )
    if not comprovantes_ativos:
        raise ValidationError(
            "Esta inscrição não possui comprovante de pagamento ativo pendente de conferência."
        )

    ultimo_comp = comprovantes_ativos[0]
    obs_limpa = (observacao or "").strip()[:280]

    if aprovar:
        now = timezone.now()
        if cobranca.status != StatusCobranca.PAGA:
            cobranca.status = StatusCobranca.PAGA
            cobranca.valor_pago = cobranca.valor_nominal
            cobranca.pago_em = now
        cobranca.observacao_conciliacao = (
            obs_limpa or "Comprovante conferido e pagamento homologado pela equipe financeira."
        )
        cobranca.conciliado_por_id = actor_id
        cobranca.save(
            update_fields=[
                "status",
                "valor_pago",
                "pago_em",
                "observacao_conciliacao",
                "conciliado_por_id",
                "updated_at",
            ]
        )

        if inscricao.status == InscricaoStatus.AGUARDANDO_PAGAMENTO:
            inscricao.status = InscricaoStatus.CONFIRMADA
            inscricao.save(update_fields=["status", "updated_at"])

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="PAYMENT_RECEIPT_APPROVED",
            entity_type="Cobranca",
            entity_id=str(cobranca.pk),
            after_hash=ultimo_comp.arquivo_sha256,
            diff_payload={
                "inscricao_id": str(inscricao.pk),
                "protocolo": inscricao.protocolo,
                "nosso_numero": cobranca.nosso_numero,
                "valor_pago": str(cobranca.valor_pago),
                "comprovante_id": str(ultimo_comp.pk),
                "inscricao_status": inscricao.status,
            },
        )
        return {
            "inscricao_status": inscricao.status,
            "cobranca_status": cobranca.status,
        }

    if len(obs_limpa) < 8:
        raise ValidationError(
            "Informe o motivo da recusa do comprovante (mínimo de 8 caracteres) "
            "para orientar o candidato."
        )

    # Sem hard delete (Regra 01/03 & LSP): arquiva logicamente comprovantes recusados via archive()
    for comp in comprovantes_ativos:
        comp.archive()

    cobranca.observacao_conciliacao = f"Comprovante recusado: {obs_limpa}"[:280]
    cobranca.conciliado_por_id = actor_id
    cobranca.save(update_fields=["observacao_conciliacao", "conciliado_por_id", "updated_at"])

    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action="PAYMENT_RECEIPT_REJECTED",
        entity_type="Cobranca",
        entity_id=str(cobranca.pk),
        before_hash=ultimo_comp.arquivo_sha256,
        diff_payload={
            "inscricao_id": str(inscricao.pk),
            "protocolo": inscricao.protocolo,
            "motivo": obs_limpa,
            "comprovantes_arquivados": len(comprovantes_ativos),
        },
    )
    return {
        "inscricao_status": inscricao.status,
        "cobranca_status": cobranca.status,
    }
