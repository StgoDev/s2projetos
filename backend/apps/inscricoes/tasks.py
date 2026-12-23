"""Tasks Celery idempotentes de `inscricoes` (recebem apenas IDs primitivos, sem PII no Redis)."""

from __future__ import annotations

from celery import shared_task
from django.db import transaction
from django.utils import timezone

from apps.core_audit.lgpd import compute_sha256_bytes
from apps.core_audit.models import AuditLogEntry
from apps.inscricoes.models import Inscricao, InscricaoStatus


@shared_task(bind=True, acks_late=True, max_retries=3)
def emitir_cci_inscricao_task(self, inscricao_id: str) -> dict[str, str]:
    """Emite de forma idempotente o Cartão de Confirmação de Inscrição (CCI) com hash SHA-256."""
    with transaction.atomic():
        insc = (
            Inscricao.objects.select_for_update()
            .select_related("certame", "cargo", "candidato")
            .get(pk=inscricao_id)
        )
        if insc.cci_sha256:
            return {"status": "already_issued", "cci_sha256": insc.cci_sha256}

        if insc.status != InscricaoStatus.CONFIRMADA:
            return {"status": "skipped_not_confirmed", "inscricao_status": insc.status}

        payload_cci = (
            f"CCI|{insc.protocolo}|{insc.certame.codigo}|{insc.cargo.codigo}|"
            f"{insc.candidato.cpf_mascarado}"
        ).encode()
        digest = compute_sha256_bytes(payload_cci)
        insc.cci_storage_key = f"candidatos/{insc.certame_id}/cci/{insc.pk}.pdf"
        insc.cci_sha256 = digest
        insc.cci_emitido_em = timezone.now()
        insc.save(update_fields=["cci_storage_key", "cci_sha256", "cci_emitido_em", "updated_at"])

        AuditLogEntry.objects.create(
            actor_id="worker:celery",
            actor_role="SYSTEM_WORKER",
            action="CCI_ISSUED",
            entity_type="Inscricao",
            entity_id=str(insc.pk),
            correlation_id=str(self.request.id or ""),
            after_hash=digest,
            diff_payload={"protocolo": insc.protocolo, "cci_sha256": digest},
        )
        return {"status": "issued", "cci_sha256": digest}
