"""Comando `bootstrap_producao`: inicializa grupos RBAC e operadores reais via variáveis `.env`."""

from __future__ import annotations

import os

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management.base import BaseCommand
from django.db import connection, transaction

from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.models import AuditLogEntry


class Command(BaseCommand):
    help = (
        "Garante grupos RBAC em produção e provisiona operadores iniciais apenas quando "
        "as senhas seguras forem informadas via variáveis de ambiente."
    )

    @transaction.atomic
    def handle(self, *args, **options):
        if connection.vendor == "postgresql":
            with connection.cursor() as cursor:
                cursor.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto;")
                cursor.execute("CREATE EXTENSION IF NOT EXISTS citext;")
                cursor.execute("CREATE EXTENSION IF NOT EXISTS btree_gist;")

        created_groups = 0
        for role_code, _label in SystemRole.choices:
            _, created = Group.objects.get_or_create(name=role_code)
            if created:
                created_groups += 1

        user_model = get_user_model()
        env_specs = [
            (
                os.environ.get("BOOTSTRAP_GESTOR_USER", "gestor.edital").strip(),
                os.environ.get("BOOTSTRAP_GESTOR_EMAIL", "gestor@s2projetos.com.br").strip(),
                os.environ.get("BOOTSTRAP_GESTOR_PASSWORD", "").strip(),
                SystemRole.GESTOR_EDITAL,
            ),
            (
                os.environ.get("BOOTSTRAP_HOMOLOGADOR_USER", "homologador").strip(),
                os.environ.get(
                    "BOOTSTRAP_HOMOLOGADOR_EMAIL",
                    "homologacao@s2projetos.com.br",
                ).strip(),
                os.environ.get("BOOTSTRAP_HOMOLOGADOR_PASSWORD", "").strip(),
                SystemRole.HOMOLOGADOR,
            ),
            (
                os.environ.get("BOOTSTRAP_AUDITOR_USER", "auditor").strip(),
                os.environ.get("BOOTSTRAP_AUDITOR_EMAIL", "auditoria@s2projetos.com.br").strip(),
                os.environ.get("BOOTSTRAP_AUDITOR_PASSWORD", "").strip(),
                SystemRole.AUDITOR_CONTROLE_INTERNO,
            ),
        ]

        provisioned_users: list[str] = []
        for username, email, raw_password, role_code in env_specs:
            if not username or not raw_password:
                continue
            if len(raw_password) < 10:
                self.stderr.write(
                    self.style.WARNING(
                        f"[bootstrap_producao] Ignorando '{username}': senha de produção deve "
                        "possuir ao menos 10 caracteres."
                    )
                )
                continue

            user, created = user_model.objects.get_or_create(
                username=username,
                defaults={"email": email, "is_active": True},
            )
            if created or not user.check_password(raw_password):
                user.email = email
                user.is_active = True
                user.set_password(raw_password)
                user.save()

            RoleAssignment.objects.update_or_create(
                user=user,
                role=role_code,
                certame_scope_id=None,
                orgao_scope_id=None,
                defaults={"assigned_by_id": "system:bootstrap_producao", "active": True},
            )
            provisioned_users.append(f"{username}:{role_code}")

        if provisioned_users and not AuditLogEntry.objects.filter(
            action="PRODUCTION_RBAC_BOOTSTRAPPED"
        ).exists():
            AuditLogEntry.objects.create(
                actor_id="system:bootstrap_producao",
                actor_role="PLATFORM_BOOTSTRAP",
                action="PRODUCTION_RBAC_BOOTSTRAPPED",
                entity_type="SystemBootstrap",
                entity_id="rbac-v1",
                diff_payload={"provisioned_operators": provisioned_users},
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"[bootstrap_producao] Grupos RBAC criados: {created_groups}; "
                f"Operadores provisionados via env: {len(provisioned_users)}."
            )
        )
