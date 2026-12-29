"""Módulo 2 (`editais`): Órgãos, Certames, Cargos, Cotas, Cronograma, Retificações e Histórico."""

from __future__ import annotations

import re
from decimal import Decimal

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import models, transaction
from django.db.models import F, Max, Q
from django.utils import timezone

from apps.accounts.models import assert_segregation_of_duties
from apps.core_audit.models import AuditLogEntry, SoftArchiveAuditModel

SHA256_HEX_RE = re.compile(r"^[a-fA-F0-9]{64}$")


def default_tiebreak_config() -> dict:
    return {
        "estatuto_idoso_60_mais": True,
        "idade_corte_referencia": "ENCERRAMENTO_INSCRICOES",
        "criteria_order": [
            "IDADE_60_MAIS",
            "CONHECIMENTOS_ESPECIFICOS",
            "LINGUA_PORTUGUESA",
            "PROVA_DISCURSIVA",
            "TITULOS",
            "MAIOR_IDADE_DIAS",
        ],
    }


def default_payment_methods() -> list[str]:
    return ["PIX", "BOLETO"]


class EsferaAdministrativa(models.TextChoices):
    FEDERAL = "FEDERAL", "Federal"
    ESTADUAL = "ESTADUAL", "Estadual"
    MUNICIPAL = "MUNICIPAL", "Municipal"
    DISTRITAL = "DISTRITAL", "Distrital"


class ModalidadeCertame(models.TextChoices):
    CONCURSO_PUBLICO = "CONCURSO_PUBLICO", "Concurso Público Efetivo"
    PROCESSO_SELETIVO_SIMPLIFICADO = (
        "PROCESSO_SELETIVO_SIMPLIFICADO",
        "Processo Seletivo Simplificado",
    )


class OrgaoContratante(SoftArchiveAuditModel):
    nome = models.CharField(max_length=200)
    sigla = models.CharField(max_length=32, db_index=True)
    cnpj = models.CharField(max_length=14, unique=True)
    uf = models.CharField(max_length=2)
    esfera = models.CharField(max_length=16, choices=EsferaAdministrativa.choices)
    ativo = models.BooleanField(default=True, db_index=True)

    class Meta:
        db_table = "editais_orgao_contratante"
        ordering = ["sigla", "nome"]

    def __str__(self) -> str:
        return f"{self.sigla} - {self.nome}"


class CertameStatus(models.TextChoices):
    RASCUNHO = "RASCUNHO", "Rascunho"
    PUBLICADO = "PUBLICADO", "Publicado"
    INSCRICOES_ABERTAS = "INSCRICOES_ABERTAS", "Inscrições Abertas"
    EM_AVALIACAO = "EM_AVALIACAO", "Em Avaliação"
    HOMOLOGADO = "HOMOLOGADO", "Homologado"
    EM_CONVOCACAO = "EM_CONVOCACAO", "Em Convocação"
    ENCERRADO = "ENCERRADO", "Encerrado"
    SUSPENSO = "SUSPENSO", "Suspenso"
    ANULADO = "ANULADO", "Anulado"


ALLOWED_CERTAME_TRANSITIONS: dict[str, frozenset[str]] = {
    CertameStatus.RASCUNHO: frozenset({CertameStatus.PUBLICADO, CertameStatus.ANULADO}),
    CertameStatus.PUBLICADO: frozenset(
        {CertameStatus.INSCRICOES_ABERTAS, CertameStatus.SUSPENSO, CertameStatus.ANULADO}
    ),
    CertameStatus.INSCRICOES_ABERTAS: frozenset(
        {CertameStatus.EM_AVALIACAO, CertameStatus.SUSPENSO, CertameStatus.ANULADO}
    ),
    CertameStatus.EM_AVALIACAO: frozenset(
        {CertameStatus.HOMOLOGADO, CertameStatus.SUSPENSO, CertameStatus.ANULADO}
    ),
    CertameStatus.HOMOLOGADO: frozenset({CertameStatus.EM_CONVOCACAO, CertameStatus.SUSPENSO}),
    CertameStatus.EM_CONVOCACAO: frozenset({CertameStatus.ENCERRADO, CertameStatus.SUSPENSO}),
    CertameStatus.SUSPENSO: frozenset(
        {
            CertameStatus.PUBLICADO,
            CertameStatus.INSCRICOES_ABERTAS,
            CertameStatus.EM_AVALIACAO,
            CertameStatus.HOMOLOGADO,
            CertameStatus.EM_CONVOCACAO,
            CertameStatus.ANULADO,
        }
    ),
    CertameStatus.ENCERRADO: frozenset(),
    CertameStatus.ANULADO: frozenset(),
}


class Certame(SoftArchiveAuditModel):
    orgao = models.ForeignKey(
        OrgaoContratante,
        on_delete=models.PROTECT,
        related_name="certames",
    )
    codigo = models.CharField(max_length=40, unique=True)
    slug = models.SlugField(max_length=120, unique=True)
    titulo = models.CharField(max_length=255)
    numero_edital = models.CharField(max_length=40)
    modalidade_certame = models.CharField(
        max_length=40,
        choices=ModalidadeCertame.choices,
        default=ModalidadeCertame.CONCURSO_PUBLICO,
    )
    versao_vigente = models.PositiveIntegerField(default=1)
    status = models.CharField(
        max_length=32,
        choices=CertameStatus.choices,
        default=CertameStatus.RASCUNHO,
        db_index=True,
    )
    edital_pdf_key = models.CharField(max_length=255, blank=True, default="")
    edital_pdf_sha256 = models.CharField(max_length=64, blank=True, default="")
    regras_desempate = models.JSONField(default=default_tiebreak_config)
    pesos_avaliacao = models.JSONField(default=dict, blank=True)
    metodos_pagamento_aceitos = models.JSONField(default=default_payment_methods, blank=True)
    exige_titulos_na_inscricao = models.BooleanField(default=False)
    contato_oficial_email = models.EmailField(blank=True, default="")
    validade_meses = models.PositiveSmallIntegerField(default=24)
    elaborado_por_id = models.CharField(max_length=64)
    ultimo_editor_id = models.CharField(max_length=64, blank=True, default="")
    homologado_por_id = models.CharField(max_length=64, blank=True, default="")
    publicado_em = models.DateTimeField(null=True, blank=True)
    homologado_em = models.DateTimeField(null=True, blank=True)
    visivel_externamente = models.BooleanField(default=True, db_index=True)
    ocultado_motivo = models.CharField(max_length=280, blank=True, default="")
    ocultado_em = models.DateTimeField(null=True, blank=True)
    ocultado_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "editais_certame"
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.codigo} ({self.get_status_display()})"

    def clean(self) -> None:
        if self.edital_pdf_sha256 and not SHA256_HEX_RE.match(self.edital_pdf_sha256):
            raise ValidationError(
                "edital_pdf_sha256 deve conter exatamente 64 caracteres hexadecimais."
            )
        if not (self.regras_desempate or {}).get("estatuto_idoso_60_mais", False):
            raise ValidationError(
                "Critério primário do Estatuto da Pessoa Idosa (>= 60 anos) é obrigatório por lei."
            )

    @transaction.atomic
    def transition_to(
        self,
        new_status: str,
        *,
        actor_id: str,
        actor_role: str,
        reason: str = "",
        correlation_id: str = "",
    ) -> None:
        locked = Certame.objects.select_for_update().get(pk=self.pk)
        old_status = locked.status
        allowed = ALLOWED_CERTAME_TRANSITIONS.get(old_status, frozenset())
        if new_status not in allowed:
            raise ValidationError(f"Transição inválida de '{old_status}' para '{new_status}'.")

        if new_status == CertameStatus.PUBLICADO:
            if not SHA256_HEX_RE.match(locked.edital_pdf_sha256 or ""):
                raise ValidationError(
                    "Não é permitido publicar certame sem hash SHA-256 válido do PDF oficial."
                )
            assert_segregation_of_duties(
                creator_id=locked.elaborado_por_id,
                approver_id=actor_id,
                action_label="PUBLICACAO_EDITAL",
            )
            if locked.ultimo_editor_id:
                assert_segregation_of_duties(
                    creator_id=locked.ultimo_editor_id,
                    approver_id=actor_id,
                    action_label="PUBLICACAO_EDITAL_ULTIMA_EDICAO",
                )
            locked.publicado_em = locked.publicado_em or timezone.now()
            locked.homologado_por_id = actor_id
            if old_status == CertameStatus.RASCUNHO:
                locked.visivel_externamente = True
                locked.ocultado_motivo = ""
                locked.ocultado_em = None
                locked.ocultado_por_id = ""

        if new_status == CertameStatus.HOMOLOGADO:
            assert_segregation_of_duties(
                creator_id=locked.elaborado_por_id,
                approver_id=actor_id,
                action_label="HOMOLOGACAO_RESULTADO_FINAL",
            )
            if locked.ultimo_editor_id:
                assert_segregation_of_duties(
                    creator_id=locked.ultimo_editor_id,
                    approver_id=actor_id,
                    action_label="HOMOLOGACAO_RESULTADO_ULTIMA_EDICAO",
                )
            locked.homologado_em = timezone.now()
            locked.homologado_por_id = actor_id

        locked.status = new_status
        locked.full_clean()
        locked.save()

        audit_entry = AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="CERTAME_STATUS_CHANGED",
            entity_type="Certame",
            entity_id=str(locked.pk),
            correlation_id=correlation_id,
            before_hash=locked.edital_pdf_sha256,
            after_hash=locked.edital_pdf_sha256,
            diff_payload={
                "codigo": locked.codigo,
                "from_status": old_status,
                "to_status": new_status,
                "reason": reason,
                "versao_vigente": locked.versao_vigente,
                "edital_pdf_sha256": locked.edital_pdf_sha256,
            },
        )
        CertameEdicaoHistorico.registrar_evento(
            certame=locked,
            tipo_evento=TipoEventoEdicaoCertame.TRANSICAO_STATUS,
            actor_id=actor_id,
            actor_role=actor_role,
            motivo=reason or f"Transição de status: {old_status} -> {new_status}",
            status_no_momento=new_status,
            versao_antes=locked.versao_vigente,
            versao_depois=locked.versao_vigente,
            before_pdf_sha256=locked.edital_pdf_sha256,
            after_pdf_sha256=locked.edital_pdf_sha256,
            diff_campos=[
                {
                    "escopo": "CERTAME",
                    "campo": "status",
                    "rotulo": "Status Oficial do Certame",
                    "antes": old_status,
                    "depois": new_status,
                }
            ],
            audit_entry_hash=audit_entry.entry_hash,
        )
        self.refresh_from_db()

    @transaction.atomic
    def alterar_visibilidade_externa(
        self,
        *,
        visivel: bool,
        actor_id: str,
        actor_role: str,
        motivo: str = "",
        correlation_id: str = "",
    ) -> None:
        """Ativa (Liberar Edital) ou desativa (Tornar Indisponível) a exibição externa."""
        locked = Certame.objects.select_for_update().get(pk=self.pk)
        motivo_limpo = (motivo or "").strip()

        if visivel:
            if locked.status == CertameStatus.RASCUNHO:
                raise ValidationError(
                    "Não é permitido liberar externamente um edital ainda em RASCUNHO. "
                    "Homologue a publicação antes de liberá-lo no portal público."
                )
            if locked.status == CertameStatus.ANULADO:
                raise ValidationError(
                    "Não é permitido liberar externamente um edital com status ANULADO."
                )
            if not SHA256_HEX_RE.match(locked.edital_pdf_sha256 or ""):
                raise ValidationError(
                    "Não é permitido liberar externamente certame sem hash SHA-256 válido do PDF."
                )
        else:
            if len(motivo_limpo) < 8:
                raise ValidationError(
                    "Informe o motivo da contingência (mínimo de 8 caracteres) para tornar o "
                    "edital indisponível na visualização externa."
                )

        antes_visivel = bool(locked.visivel_externamente)
        antes_motivo = locked.ocultado_motivo

        locked.visivel_externamente = bool(visivel)
        if not visivel:
            locked.ocultado_motivo = motivo_limpo[:280]
            locked.ocultado_em = timezone.now()
            locked.ocultado_por_id = actor_id
        else:
            locked.ocultado_motivo = ""
            locked.ocultado_em = None
            locked.ocultado_por_id = ""

        locked.full_clean()
        locked.save()

        motivo_auditoria = motivo_limpo or (
            "Liberação do edital para visualização externa após conferência no SSR Público"
        )

        audit_entry = AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="CERTAME_EXTERNAL_VISIBILITY_CHANGED",
            entity_type="Certame",
            entity_id=str(locked.pk),
            correlation_id=correlation_id,
            before_hash=locked.edital_pdf_sha256,
            after_hash=locked.edital_pdf_sha256,
            diff_payload={
                "codigo": locked.codigo,
                "status": locked.status,
                "from_visible": antes_visivel,
                "to_visible": bool(visivel),
                "previous_hidden_reason": antes_motivo,
                "reason": motivo_auditoria,
                "versao_vigente": locked.versao_vigente,
            },
        )
        CertameEdicaoHistorico.registrar_evento(
            certame=locked,
            tipo_evento=TipoEventoEdicaoCertame.ALTERACAO_VISIBILIDADE_EXTERNA,
            actor_id=actor_id,
            actor_role=actor_role,
            motivo=motivo_auditoria,
            status_no_momento=locked.status,
            versao_antes=locked.versao_vigente,
            versao_depois=locked.versao_vigente,
            before_pdf_sha256=locked.edital_pdf_sha256,
            after_pdf_sha256=locked.edital_pdf_sha256,
            diff_campos=[
                {
                    "escopo": "CERTAME",
                    "campo": "visivel_externamente",
                    "rotulo": "Exibição Externa no Portal Público",
                    "antes": (
                        "Liberado e Visível no Portal Público"
                        if antes_visivel
                        else (
                            f"Oculto do Público ({antes_motivo})"
                            if antes_motivo
                            else "Oculto do Público Externo"
                        )
                    ),
                    "depois": (
                        "Liberado e Visível no Portal Público"
                        if visivel
                        else f"Indisponível ao Público / Contingência ({motivo_limpo})"
                    ),
                }
            ],
            audit_entry_hash=audit_entry.entry_hash,
        )
        self.refresh_from_db()


class Cargo(SoftArchiveAuditModel):
    certame = models.ForeignKey(Certame, on_delete=models.PROTECT, related_name="cargos")
    codigo = models.CharField(max_length=32)
    nome = models.CharField(max_length=200)
    escolaridade = models.CharField(max_length=255)
    carga_horaria = models.CharField(max_length=32, default="40h")
    remuneracao_inicial = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    taxa_inscricao = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    vagas_imediatas = models.PositiveIntegerField(default=0)
    cadastro_reserva = models.PositiveIntegerField(default=0)
    possui_cadastro_reserva = models.BooleanField(default=True)

    class Meta:
        db_table = "editais_cargo"
        constraints = [
            models.UniqueConstraint(fields=["certame", "codigo"], name="uniq_cargo_por_certame"),
            models.CheckConstraint(
                condition=Q(taxa_inscricao__gte=Decimal("0.00"))
                & Q(remuneracao_inicial__gte=Decimal("0.00")),
                name="chk_cargo_valores_nao_negativos",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.codigo} - {self.nome}"


class ModalidadeVaga(models.TextChoices):
    AMPLA_CONCORRENCIA = "AC", "Ampla Concorrência"
    PCD = "PCD", "Pessoa com Deficiência (PcD)"
    NEGROS_PPP = "PPP", "Pretos e Pardos (Cota Étnico-Racial)"
    INDIGENAS = "INDIGENA", "Indígenas"
    QUILOMBOLAS = "QUILOMBOLA", "Quilombolas"
    OUTRA = "OUTRA", "Outra Ação Afirmativa Legal"


class ReservaVaga(SoftArchiveAuditModel):
    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="reservas_vagas")
    modalidade = models.CharField(max_length=20, choices=ModalidadeVaga.choices)
    quantidade_vagas = models.PositiveIntegerField(default=0)
    percentual_aplicado = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=Decimal("0.00"),
    )
    ordem_alternancia = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = "editais_reserva_vaga"
        constraints = [
            models.UniqueConstraint(
                fields=["cargo", "modalidade"],
                name="uniq_modalidade_por_cargo",
            ),
        ]


class EtapaCronograma(SoftArchiveAuditModel):
    certame = models.ForeignKey(Certame, on_delete=models.PROTECT, related_name="cronograma")
    codigo_etapa = models.CharField(max_length=64, db_index=True)
    titulo = models.CharField(max_length=200)
    inicio_em = models.DateTimeField(db_index=True)
    fim_em = models.DateTimeField(db_index=True)
    publicada = models.BooleanField(default=True)
    superseded_by = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="versoes_anteriores",
    )

    class Meta:
        db_table = "editais_etapa_cronograma"
        ordering = ["inicio_em"]
        constraints = [
            models.CheckConstraint(
                condition=Q(inicio_em__lt=F("fim_em")),
                name="chk_cronograma_inicio_antes_do_fim",
            ),
        ]

    def is_open(self, reference_time=None) -> bool:
        """Verifica abertura de janela exclusivamente pelo relógio do servidor."""
        now = reference_time or timezone.now()
        if self.archived_at is not None or self.superseded_by_id is not None or not self.publicada:
            return False
        return self.inicio_em <= now <= self.fim_em


class Retificacao(SoftArchiveAuditModel):
    certame = models.ForeignKey(Certame, on_delete=models.PROTECT, related_name="retificacoes")
    numero_sequencial = models.PositiveIntegerField()
    resumo_publico = models.CharField(max_length=255)
    fundamentacao = models.TextField()
    pdf_storage_key = models.CharField(max_length=255)
    pdf_sha256 = models.CharField(max_length=64)
    before_pdf_sha256 = models.CharField(max_length=64)
    diff_normativo = models.JSONField(default=dict, blank=True)
    elaborado_por_id = models.CharField(max_length=64)
    homologado_por_id = models.CharField(max_length=64)
    publicada_em = models.DateTimeField(default=timezone.now, editable=False)

    class Meta:
        db_table = "editais_retificacao"
        ordering = ["numero_sequencial"]
        constraints = [
            models.UniqueConstraint(
                fields=["certame", "numero_sequencial"],
                name="uniq_retificacao_sequencial_por_certame",
            ),
        ]

    @classmethod
    @transaction.atomic
    def publicar_retificacao(
        cls,
        *,
        certame: Certame,
        resumo_publico: str,
        fundamentacao: str,
        pdf_storage_key: str,
        pdf_sha256: str,
        diff_normativo: dict,
        elaborado_por_id: str,
        homologado_por_id: str,
        actor_role: str = "HOMOLOGADOR",
        correlation_id: str = "",
    ) -> Retificacao:
        if not SHA256_HEX_RE.match(pdf_sha256 or ""):
            raise ValidationError("pdf_sha256 da retificação deve ter 64 caracteres hexadecimais.")

        assert_segregation_of_duties(
            creator_id=elaborado_por_id,
            approver_id=homologado_por_id,
            action_label="PUBLICACAO_RETIFICACAO_EDITAL",
        )

        locked_certame = Certame.objects.select_for_update().get(pk=certame.pk)
        before_sha = locked_certame.edital_pdf_sha256
        versao_anterior = locked_certame.versao_vigente
        next_seq = (
            cls.objects.filter(certame=locked_certame)
            .order_by("-numero_sequencial")
            .values_list("numero_sequencial", flat=True)
            .first()
            or 0
        ) + 1

        retificacao = cls.objects.create(
            certame=locked_certame,
            numero_sequencial=next_seq,
            resumo_publico=resumo_publico,
            fundamentacao=fundamentacao,
            pdf_storage_key=pdf_storage_key,
            pdf_sha256=pdf_sha256,
            before_pdf_sha256=before_sha,
            diff_normativo=diff_normativo,
            elaborado_por_id=elaborado_por_id,
            homologado_por_id=homologado_por_id,
        )

        locked_certame.versao_vigente += 1
        locked_certame.edital_pdf_key = pdf_storage_key
        locked_certame.edital_pdf_sha256 = pdf_sha256
        locked_certame.save(
            update_fields=["versao_vigente", "edital_pdf_key", "edital_pdf_sha256", "updated_at"]
        )

        audit_entry = AuditLogEntry.objects.create(
            actor_id=homologado_por_id,
            actor_role=actor_role,
            action="EDITAL_RECTIFIED",
            entity_type="Retificacao",
            entity_id=str(retificacao.pk),
            correlation_id=correlation_id,
            before_hash=before_sha,
            after_hash=pdf_sha256,
            diff_payload={
                "certame_id": str(locked_certame.pk),
                "certame_codigo": locked_certame.codigo,
                "numero_sequencial": next_seq,
                "versao_vigente": locked_certame.versao_vigente,
                "elaborado_por_id": elaborado_por_id,
                "homologado_por_id": homologado_por_id,
                "resumo_publico": resumo_publico,
                "diff_normativo": diff_normativo,
            },
        )
        CertameEdicaoHistorico.registrar_evento(
            certame=locked_certame,
            tipo_evento=TipoEventoEdicaoCertame.RETIFICACAO_FORMAL,
            actor_id=homologado_por_id,
            actor_role=actor_role,
            motivo=f"{resumo_publico} — {fundamentacao}",
            status_no_momento=locked_certame.status,
            versao_antes=versao_anterior,
            versao_depois=locked_certame.versao_vigente,
            before_pdf_sha256=before_sha,
            after_pdf_sha256=pdf_sha256,
            diff_campos=[
                {
                    "escopo": "CERTAME",
                    "campo": "edital_pdf_sha256",
                    "rotulo": f"Publicação da Retificação nº {next_seq} (Hash SHA-256)",
                    "antes": before_sha or "(Sem hash)",
                    "depois": pdf_sha256,
                }
            ],
            audit_entry_hash=audit_entry.entry_hash,
        )
        return retificacao

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionDenied(
                "Retificação já publicada é imutável; publique nova retificação sequencial."
            )
        super().save(*args, **kwargs)


class TipoEventoEdicaoCertame(models.TextChoices):
    CRIACAO_RASCUNHO = "CRIACAO_RASCUNHO", "Criação Inicial do Rascunho"
    EDICAO_RASCUNHO = "EDICAO_RASCUNHO", "Edição em Rascunho"
    EDICAO_PUBLICADO_VERSIONADA = (
        "EDICAO_PUBLICADO_VERSIONADA",
        "Edição Versionada de Edital Publicado",
    )
    ALTERACAO_CRONOGRAMA = "ALTERACAO_CRONOGRAMA", "Alteração de Janela do Cronograma"
    TRANSICAO_STATUS = "TRANSICAO_STATUS", "Mudança de Status / Homologação"
    ALTERACAO_VISIBILIDADE_EXTERNA = (
        "ALTERACAO_VISIBILIDADE_EXTERNA",
        "Liberação ou Retirada da Visualização Externa",
    )
    RETIFICACAO_FORMAL = "RETIFICACAO_FORMAL", "Publicação de Retificação"


class EdicaoHistoricoQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise PermissionDenied("Histórico de edições é append-only: UPDATE é proibido.")

    def delete(self):
        raise PermissionDenied("Histórico de edições é append-only: DELETE é proibido.")


class CertameEdicaoHistorico(models.Model):
    """Registro imutável de quem editou o edital, quando, motivo, como era antes e como ficou."""

    id = models.BigAutoField(primary_key=True)
    certame = models.ForeignKey(
        Certame,
        on_delete=models.PROTECT,
        related_name="historico_edicoes",
    )
    numero_revisao = models.PositiveIntegerField()
    tipo_evento = models.CharField(
        max_length=40,
        choices=TipoEventoEdicaoCertame.choices,
        db_index=True,
    )
    actor_id = models.CharField(max_length=64, editable=False, db_index=True)
    actor_role = models.CharField(max_length=64, editable=False)
    occurred_at = models.DateTimeField(default=timezone.now, editable=False, db_index=True)
    motivo = models.TextField(blank=True, default="", editable=False)
    status_no_momento = models.CharField(max_length=32, editable=False)
    versao_antes = models.PositiveIntegerField(default=1, editable=False)
    versao_depois = models.PositiveIntegerField(default=1, editable=False)
    before_pdf_sha256 = models.CharField(max_length=64, blank=True, default="", editable=False)
    after_pdf_sha256 = models.CharField(max_length=64, blank=True, default="", editable=False)
    before_snapshot = models.JSONField(default=dict, blank=True, editable=False)
    after_snapshot = models.JSONField(default=dict, blank=True, editable=False)
    diff_campos = models.JSONField(default=list, blank=True, editable=False)
    audit_entry_hash = models.CharField(max_length=64, blank=True, default="", editable=False)

    objects = EdicaoHistoricoQuerySet.as_manager()

    class Meta:
        db_table = "editais_certame_edicao_historico"
        ordering = ["-numero_revisao"]
        constraints = [
            models.UniqueConstraint(
                fields=["certame", "numero_revisao"],
                name="uniq_revisao_historico_por_certame",
            ),
        ]

    @classmethod
    def registrar_evento(
        cls,
        *,
        certame: Certame,
        tipo_evento: str,
        actor_id: str,
        actor_role: str,
        motivo: str,
        status_no_momento: str,
        versao_antes: int,
        versao_depois: int,
        before_pdf_sha256: str = "",
        after_pdf_sha256: str = "",
        before_snapshot: dict | None = None,
        after_snapshot: dict | None = None,
        diff_campos: list[dict] | None = None,
        audit_entry_hash: str = "",
    ) -> CertameEdicaoHistorico:
        max_rev = (
            cls.objects.filter(certame=certame).aggregate(m=Max("numero_revisao"))["m"] or 0
        )
        return cls.objects.create(
            certame=certame,
            numero_revisao=max_rev + 1,
            tipo_evento=tipo_evento,
            actor_id=actor_id,
            actor_role=actor_role,
            motivo=motivo.strip(),
            status_no_momento=status_no_momento,
            versao_antes=versao_antes,
            versao_depois=versao_depois,
            before_pdf_sha256=before_pdf_sha256,
            after_pdf_sha256=after_pdf_sha256,
            before_snapshot=before_snapshot or {},
            after_snapshot=after_snapshot or {},
            diff_campos=diff_campos or [],
            audit_entry_hash=audit_entry_hash,
        )

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise PermissionDenied("CertameEdicaoHistorico é imutável e não pode ser alterado.")
        super().save(*args, **kwargs)

    def delete(self, using=None, keep_parents=False):
        raise PermissionDenied("CertameEdicaoHistorico é imutável e não pode ser removido.")
