"""Módulo 6 (`recursos`): Interposição em Janela Rígida, Relatoria Cega e Pareceres."""

from __future__ import annotations

import uuid

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import models, transaction
from django.utils import timezone

from apps.accounts.models import SystemRole
from apps.core_audit.models import AuditLogEntry, SoftArchiveAuditModel
from apps.editais.models import EtapaCronograma
from apps.inscricoes.models import DocumentoCandidato, Inscricao


class FaseRecurso(models.TextChoices):
    ISENCAO = "ISENCAO", "Indeferimento de Isenção"
    GABARITO_PRELIMINAR = "GABARITO_PRELIMINAR", "Gabarito Oficial Preliminar"
    NOTA_DISCURSIVA = "NOTA_DISCURSIVA", "Nota Preliminar da Prova Discursiva"
    HETEROIDENTIFICACAO = "HETEROIDENTIFICACAO", "Parecer de Heteroidentificação"
    PERICIA_PCD = "PERICIA_PCD", "Parecer Biopsicossocial (PcD)"
    CLASSIFICACAO_PRELIMINAR = "CLASSIFICACAO_PRELIMINAR", "Classificação Preliminar"


class StatusRecurso(models.TextChoices):
    PROTOCOLADO = "PROTOCOLADO", "Protocolado"
    EM_ANALISE = "EM_ANALISE", "Em Análise pelo Relator"
    DEFERIDO = "DEFERIDO", "Deferido"
    DEFERIDO_PARCIAL = "DEFERIDO_PARCIAL", "Deferido Parcialmente"
    INDEFERIDO = "INDEFERIDO", "Indeferido"


class RecursoAdministrativo(SoftArchiveAuditModel):
    protocolo = models.CharField(max_length=40, unique=True, db_index=True)
    codigo_anonimo_recurso = models.CharField(max_length=48, unique=True, db_index=True)
    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="recursos",
    )
    etapa_janela = models.ForeignKey(
        EtapaCronograma,
        on_delete=models.PROTECT,
        related_name="recursos",
    )
    fase = models.CharField(max_length=32, choices=FaseRecurso.choices, db_index=True)
    questao_referencia = models.CharField(max_length=32, blank=True, default="GERAL")
    fundamentacao = models.TextField()
    anexo_privado = models.ForeignKey(
        DocumentoCandidato,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="recursos_vinculados",
    )
    protocolado_em = models.DateTimeField(editable=False)
    relator_id = models.CharField(max_length=64, blank=True, default="")
    status = models.CharField(
        max_length=24,
        choices=StatusRecurso.choices,
        default=StatusRecurso.PROTOCOLADO,
        db_index=True,
    )
    parecer_tecnico = models.TextField(blank=True, default="")
    decidido_por_id = models.CharField(max_length=64, blank=True, default="")
    decidido_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "recursos_recurso_administrativo"
        ordering = ["protocolado_em"]
        constraints = [
            models.UniqueConstraint(
                fields=["inscricao", "etapa_janela", "questao_referencia"],
                name="uniq_recurso_candidato_etapa_questao",
            ),
        ]

    @classmethod
    @transaction.atomic
    def interpor_recurso(
        cls,
        *,
        inscricao: Inscricao,
        etapa_janela: EtapaCronograma,
        fase: str,
        fundamentacao: str,
        actor_id: str,
        questao_referencia: str = "GERAL",
        anexo_privado: DocumentoCandidato | None = None,
        server_now_override=None,
    ) -> RecursoAdministrativo:
        """Valida janela temporal exclusivamente pelo relógio do servidor e gera protocolo."""
        if etapa_janela.certame_id != inscricao.certame_id:
            raise ValidationError("A janela recursal não pertence ao certame da inscrição.")

        carimbo_servidor = server_now_override or timezone.now()
        if not etapa_janela.is_open(carimbo_servidor):
            raise ValidationError(
                "Prazo recursal encerrado ou ainda não iniciado segundo o relógio oficial."
            )

        if not fundamentacao or len(fundamentacao.strip()) < 15:
            raise ValidationError("A fundamentação do recurso deve conter argumentação mínima.")

        if anexo_privado is not None and anexo_privado.inscricao_id != inscricao.pk:
            raise PermissionDenied("Anexo informado não pertence à inscrição do recorrente.")

        protocolo = f"REC-{uuid.uuid4().hex[:12].upper()}"
        cod_anon = f"RBLIND-{uuid.uuid4().hex[:12].upper()}"
        recurso = cls.objects.create(
            protocolo=protocolo,
            codigo_anonimo_recurso=cod_anon,
            inscricao=inscricao,
            etapa_janela=etapa_janela,
            fase=fase,
            questao_referencia=questao_referencia.strip() or "GERAL",
            fundamentacao=fundamentacao.strip(),
            anexo_privado=anexo_privado,
            protocolado_em=carimbo_servidor,
        )

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=SystemRole.CANDIDATO,
            action="APPEAL_SUBMITTED",
            entity_type="RecursoAdministrativo",
            entity_id=str(recurso.pk),
            diff_payload={
                "protocolo": protocolo,
                "fase": fase,
                "questao_referencia": recurso.questao_referencia,
                "protocolado_em": carimbo_servidor.isoformat(),
            },
        )
        return recurso

    @transaction.atomic
    def julgar_recurso(
        self,
        *,
        decisao: str,
        parecer_tecnico: str,
        actor_id: str,
        actor_role: str = SystemRole.HOMOLOGADOR,
    ) -> None:
        valid = {
            StatusRecurso.DEFERIDO,
            StatusRecurso.DEFERIDO_PARCIAL,
            StatusRecurso.INDEFERIDO,
        }
        if decisao not in valid:
            raise ValidationError(f"Decisão de recurso inválida: {decisao}")
        if not parecer_tecnico or len(parecer_tecnico.strip()) < 10:
            raise ValidationError("Todo julgamento de recurso exige parecer técnico motivado.")

        locked = RecursoAdministrativo.objects.select_for_update().get(pk=self.pk)
        if locked.status in valid:
            raise PermissionDenied("Recurso já julgado e publicado; utilize retificação formal.")

        locked.status = decisao
        locked.parecer_tecnico = parecer_tecnico.strip()
        locked.decidido_por_id = actor_id
        locked.decidido_em = timezone.now()
        locked.save(
            update_fields=[
                "status",
                "parecer_tecnico",
                "decidido_por_id",
                "decidido_em",
                "updated_at",
            ]
        )

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="APPEAL_DECIDED",
            entity_type="RecursoAdministrativo",
            entity_id=str(locked.pk),
            diff_payload={
                "protocolo": locked.protocolo,
                "status": decisao,
                "fase": locked.fase,
                "questao_referencia": locked.questao_referencia,
            },
        )
        self.refresh_from_db()
