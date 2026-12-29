"""Perfis RBAC, escopo por certame/órgão e validação de Segregação de Funções (SoD)."""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import models

from apps.core_audit.models import SoftArchiveAuditModel


class SystemRole(models.TextChoices):
    CANDIDATO = "CANDIDATO", "Candidato"
    AVALIADOR = "AVALIADOR", "Avaliador (Correção às Cegas)"
    COMISSAO_COTAS = "COMISSAO_COTAS", "Comissão de Heteroidentificação / Cotas"
    PERICIA_PCD = "PERICIA_PCD", "Comissão Biopsicossocial / Perícia PcD"
    GESTOR_EDITAL = "GESTOR_EDITAL", "Gestor de Edital"
    HOMOLOGADOR = "HOMOLOGADOR", "Homologador de Publicações e Resultados"
    FINANCEIRO = "FINANCEIRO", "Financeiro e Arrecadação"
    RH_ORGAO = "RH_ORGAO", "RH do Órgão Contratante"
    MARKETING_COMUNICACAO = "MARKETING_COMUNICACAO", "Marketing e Comunicação Institucional"
    AUDITOR_CONTROLE_INTERNO = "AUDITOR_CONTROLE_INTERNO", "Auditoria e Controle Interno"


def assert_segregation_of_duties(*, creator_id: str, approver_id: str, action_label: str) -> None:
    """Garante dupla custódia (four-eyes principle) entre elaborador e homologador."""
    if not creator_id or not approver_id:
        raise PermissionDenied(
            f"Segregação de funções exige autor e aprovador em '{action_label}'."
        )
    if str(creator_id).strip() == str(approver_id).strip():
        raise PermissionDenied(
            f"Violação de Segregação de Funções (SoD) em '{action_label}': "
            "o mesmo ator não pode elaborar e homologar o ato."
        )


class RoleAssignment(SoftArchiveAuditModel):
    """Vínculo auditável de papel RBAC, opcionalmente restrito a um órgão ou certame."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="role_assignments",
    )
    role = models.CharField(max_length=40, choices=SystemRole.choices, db_index=True)
    certame_scope_id = models.UUIDField(null=True, blank=True, db_index=True)
    orgao_scope_id = models.UUIDField(null=True, blank=True, db_index=True)
    mfa_enforced = models.BooleanField(default=True)
    assigned_by_id = models.CharField(max_length=64)
    active = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "accounts_role_assignment"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "role", "certame_scope_id", "orgao_scope_id"],
                name="uniq_role_assignment_scope",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id}:{self.role}"
