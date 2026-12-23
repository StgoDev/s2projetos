import pytest
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError

from apps.core_audit.lgpd import mask_cpf, sanitize_diff_payload, validate_cpf_digits
from apps.core_audit.models import AuditLogEntry, IdempotencyLedger


def test_cpf_validation_and_lgpd_masking():
    clean = validate_cpf_digits("529.982.247-25")
    assert clean == "52998224725"
    assert mask_cpf(clean) == "***.982.247-**"

    with pytest.raises(ValueError):
        validate_cpf_digits("111.111.111-11")

    sanitized = sanitize_diff_payload(
        {
            "cpf": "52998224725",
            "cid_medico": "H54.0",
            "presigned_url": "https://minio/s2-docs-private/secret",
            "nota": "85.50",
        }
    )
    assert sanitized["cpf"] == "***.982.247-**"
    assert sanitized["cid_medico"] == "[REDACTED_LGPD]"
    assert sanitized["presigned_url"] == "[REDACTED_LGPD]"
    assert sanitized["nota"] == "85.50"


@pytest.mark.django_db
def test_audit_log_is_append_only_sanitized_and_hash_chained():
    first = AuditLogEntry.objects.create(
        actor_id="user:101",
        actor_role="GESTOR_EDITAL",
        action="EDITAL_PUBLISHED",
        entity_type="Certame",
        entity_id="edital-2026-001",
        after_hash="a" * 64,
        diff_payload={"version": 1, "cpf": "52998224725"},
    )
    second = AuditLogEntry.objects.create(
        actor_id="user:202",
        actor_role="HOMOLOGADOR",
        action="EDITAL_RECTIFIED",
        entity_type="Certame",
        entity_id="edital-2026-001",
        before_hash="a" * 64,
        after_hash="b" * 64,
        diff_payload={"version": 2, "reason": "Retificação do cronograma"},
    )

    assert first.diff_payload["cpf"] == "***.982.247-**"
    assert first.prev_hash == "GENESIS"
    assert second.prev_hash == first.entry_hash
    assert first.entry_hash != second.entry_hash

    with pytest.raises(PermissionDenied):
        first.action = "TAMPERED"
        first.save()

    with pytest.raises(PermissionDenied):
        first.delete()

    with pytest.raises(PermissionDenied):
        AuditLogEntry.objects.all().update(action="TAMPERED")

    with pytest.raises(PermissionDenied):
        AuditLogEntry.objects.all().delete()


@pytest.mark.django_db
def test_idempotency_ledger_enforces_unique_key():
    IdempotencyLedger.objects.create(
        idempotency_key="pix:txid:998877",
        scope="payment_webhook",
        payload_sha256="d" * 64,
    )
    with pytest.raises(IntegrityError):
        IdempotencyLedger.objects.create(
            idempotency_key="pix:txid:998877",
            scope="payment_webhook",
            payload_sha256="d" * 64,
        )
