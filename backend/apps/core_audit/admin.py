from django.contrib import admin

from apps.core_audit.models import AuditLogEntry, IdempotencyLedger


@admin.register(AuditLogEntry)
class AuditLogEntryAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "occurred_at",
        "actor_id",
        "actor_role",
        "action",
        "entity_type",
        "entity_id",
    )
    list_filter = ("action", "actor_role", "entity_type")
    search_fields = ("actor_id", "entity_id", "correlation_id", "entry_hash")
    readonly_fields = [f.name for f in AuditLogEntry._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(IdempotencyLedger)
class IdempotencyLedgerAdmin(admin.ModelAdmin):
    list_display = ("idempotency_key", "scope", "processed_at")
    search_fields = ("idempotency_key", "scope", "payload_sha256")
    readonly_fields = [f.name for f in IdempotencyLedger._meta.fields]
