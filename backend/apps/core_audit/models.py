"""Modelos de fundação legal: trilha append-only, soft-archive e ledger de idempotência."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import models
from django.utils import timezone

from apps.core_audit.lgpd import sanitize_diff_payload


class HardDeleteForbiddenError(PermissionDenied):
    """Disparada ao tentar executar DELETE físico em entidades auditáveis de certame."""


class AuditableQuerySet(models.QuerySet):
    def delete(self):
        raise HardDeleteForbiddenError(
            "Hard delete é proibido em entidades auditáveis de certame (LGPD/Rastreabilidade). "
            "Utilize transições de status, arquivamento ou anonimização controlada."
        )


class SoftArchiveAuditModel(models.Model):
    """Classe base abstrata para entidades auditáveis de certame."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)
    archived_at = models.DateTimeField(null=True, blank=True, db_index=True)
    anonymized_at = models.DateTimeField(null=True, blank=True)

    objects = AuditableQuerySet.as_manager()

    class Meta:
        abstract = True

    def delete(self, using=None, keep_parents=False):
        raise HardDeleteForbiddenError(
            f"Hard delete bloqueado para {self.__class__.__name__} ({self.pk}). "
            "Use archive() ou rotina formal de anonimização LGPD."
        )

    def archive(self) -> None:
        self.archived_at = timezone.now()
        self.save(update_fields=["archived_at", "updated_at"])


class AuditLogQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise PermissionDenied("Trilha de auditoria é append-only: UPDATE em lote é proibido.")

    def delete(self):
        raise PermissionDenied("Trilha de auditoria é append-only: DELETE é proibido.")


class AuditLogEntry(models.Model):
    """Registro append-only encadeado por HMAC-SHA256 para atos administrativos de certame."""

    id = models.BigAutoField(primary_key=True)
    occurred_at = models.DateTimeField(default=timezone.now, editable=False, db_index=True)
    actor_id = models.CharField(max_length=64, editable=False, db_index=True)
    actor_role = models.CharField(max_length=64, editable=False)
    action = models.CharField(max_length=128, editable=False, db_index=True)
    entity_type = models.CharField(max_length=128, editable=False, db_index=True)
    entity_id = models.CharField(max_length=64, editable=False, db_index=True)
    correlation_id = models.CharField(max_length=64, blank=True, default="", editable=False)
    ip_address = models.GenericIPAddressField(null=True, blank=True, editable=False)
    before_hash = models.CharField(max_length=64, blank=True, default="", editable=False)
    after_hash = models.CharField(max_length=64, blank=True, default="", editable=False)
    diff_payload = models.JSONField(default=dict, editable=False)
    prev_hash = models.CharField(max_length=64, editable=False, default="GENESIS")
    entry_hash = models.CharField(max_length=64, unique=True, editable=False)

    objects = AuditLogQuerySet.as_manager()

    class Meta:
        db_table = "core_audit_log_entry"
        ordering = ["id"]
        indexes = [
            models.Index(
                fields=["entity_type", "entity_id", "occurred_at"],
                name="core_audit__entity__8a6d93_idx",
            ),
        ]

    @property
    def created_at(self):
        return self.occurred_at

    @staticmethod
    def compute_hash(
        *,
        prev_hash: str,
        occurred_iso: str,
        actor_id: str,
        actor_role: str,
        action: str,
        entity_type: str,
        entity_id: str,
        before_hash: str,
        after_hash: str,
        diff_payload: dict,
    ) -> str:
        canonical_diff = json.dumps(diff_payload, sort_keys=True, separators=(",", ":"))
        raw = "|".join(
            [
                prev_hash,
                occurred_iso,
                actor_id,
                actor_role,
                action,
                entity_type,
                entity_id,
                before_hash,
                after_hash,
                canonical_diff,
            ]
        )
        pepper = getattr(settings, "AUDIT_HMAC_PEPPER", "dev-audit-pepper").encode("utf-8")
        return hmac.new(pepper, raw.encode("utf-8"), hashlib.sha256).hexdigest()

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise PermissionDenied(
                "AuditLogEntry é imutável (append-only) e não pode ser alterado."
            )
        if not self.occurred_at:
            self.occurred_at = timezone.now()
        self.diff_payload = sanitize_diff_payload(self.diff_payload or {})
        if not self.entry_hash:
            last = (
                AuditLogEntry.objects.order_by("-id")
                .values_list("entry_hash", flat=True)
                .first()
            )
            self.prev_hash = last or "GENESIS"
            self.entry_hash = self.compute_hash(
                prev_hash=self.prev_hash,
                occurred_iso=self.occurred_at.isoformat(),
                actor_id=self.actor_id,
                actor_role=self.actor_role,
                action=self.action,
                entity_type=self.entity_type,
                entity_id=self.entity_id,
                before_hash=self.before_hash,
                after_hash=self.after_hash,
                diff_payload=self.diff_payload,
            )
        super().save(*args, **kwargs)

    def delete(self, using=None, keep_parents=False):
        raise PermissionDenied("AuditLogEntry é append-only e não pode ser removido.")


# Alias compatível com a nomenclatura `AuditLog` do Guia de Implementação
AuditLog = AuditLogEntry


class IdempotencyLedger(models.Model):
    """Registro único de idempotência para webhooks financeiros e tasks Celery."""

    idempotency_key = models.CharField(max_length=128, unique=True)
    scope = models.CharField(max_length=64, db_index=True)
    payload_sha256 = models.CharField(max_length=64)
    processed_at = models.DateTimeField(auto_now_add=True)
    response_snapshot = models.JSONField(default=dict)

    class Meta:
        db_table = "core_idempotency_ledger"
        indexes = [
            models.Index(
                fields=["scope", "idempotency_key"],
                name="core_idempo_scope_44b911_idx",
            ),
        ]
