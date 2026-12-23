import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="AuditLogEntry",
            fields=[
                ("id", models.BigAutoField(primary_key=True, serialize=False)),
                (
                    "occurred_at",
                    models.DateTimeField(
                        db_index=True,
                        default=django.utils.timezone.now,
                        editable=False,
                    ),
                ),
                ("actor_id", models.CharField(db_index=True, editable=False, max_length=64)),
                ("actor_role", models.CharField(editable=False, max_length=64)),
                ("action", models.CharField(db_index=True, editable=False, max_length=128)),
                ("entity_type", models.CharField(db_index=True, editable=False, max_length=128)),
                ("entity_id", models.CharField(db_index=True, editable=False, max_length=64)),
                (
                    "correlation_id",
                    models.CharField(blank=True, default="", editable=False, max_length=64),
                ),
                (
                    "ip_address",
                    models.GenericIPAddressField(blank=True, editable=False, null=True),
                ),
                (
                    "before_hash",
                    models.CharField(blank=True, default="", editable=False, max_length=64),
                ),
                (
                    "after_hash",
                    models.CharField(blank=True, default="", editable=False, max_length=64),
                ),
                ("diff_payload", models.JSONField(default=dict, editable=False)),
                ("prev_hash", models.CharField(default="GENESIS", editable=False, max_length=64)),
                ("entry_hash", models.CharField(editable=False, max_length=64, unique=True)),
            ],
            options={
                "db_table": "core_audit_log_entry",
                "ordering": ["id"],
                "indexes": [
                    models.Index(
                        fields=["entity_type", "entity_id", "occurred_at"],
                        name="core_audit__entity__8a6d93_idx",
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="IdempotencyLedger",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("idempotency_key", models.CharField(max_length=128, unique=True)),
                ("scope", models.CharField(db_index=True, max_length=64)),
                ("payload_sha256", models.CharField(max_length=64)),
                ("processed_at", models.DateTimeField(auto_now_add=True)),
                ("response_snapshot", models.JSONField(default=dict)),
            ],
            options={
                "db_table": "core_idempotency_ledger",
                "indexes": [
                    models.Index(
                        fields=["scope", "idempotency_key"],
                        name="core_idempo_scope_44b911_idx",
                    )
                ],
            },
        ),
    ]
