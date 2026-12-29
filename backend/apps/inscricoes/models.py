"""Módulo 3 (`inscricoes`): Candidatos (LGPD), Inscrições, Isenção, PcD e Uploads Privados."""

from __future__ import annotations

import uuid
from datetime import date

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import models, transaction
from django.utils import timezone

from apps.accounts.models import SystemRole
from apps.core_audit.lgpd import (
    build_opaque_s3_key,
    decrypt_sensitive_text,
    encrypt_sensitive_text,
    hash_cpf_lookup,
    mask_cpf,
    validate_cpf_digits,
    validate_upload_magic_bytes,
)
from apps.core_audit.models import AuditLogEntry, SoftArchiveAuditModel
from apps.editais.models import Cargo, Certame, EtapaCronograma, ModalidadeVaga
from apps.inscricoes.validators import (
    VALID_BRAZIL_UFS,
    CandidatoContatoEnderecoData,
    format_brazil_cep,
    format_brazil_phone,
)


class CandidatoProfile(SoftArchiveAuditModel):
    """Cadastro do candidato com CPF indexado por HMAC, criptografia Fernet e rotina LGPD."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="candidato_profile",
    )
    nome_completo = models.CharField(max_length=200)
    nome_social = models.CharField(max_length=200, blank=True, default="")
    email = models.EmailField(db_index=True)
    cpf_hash = models.CharField(max_length=64, unique=True, editable=False)
    cpf_encrypted = models.TextField(editable=False)
    cpf_mascarado = models.CharField(max_length=16, editable=False)
    data_nascimento = models.DateField()
    dados_medicos_encrypted = models.TextField(blank=True, default="", editable=False)
    foto_storage_key = models.CharField(max_length=255, blank=True, default="", editable=False)
    foto_content_type = models.CharField(max_length=64, blank=True, default="", editable=False)
    foto_sha256 = models.CharField(max_length=64, blank=True, default="", editable=False)
    doc_identidade_tipo = models.CharField(max_length=40, blank=True, default="")
    doc_identidade_storage_key = models.CharField(
        max_length=255,
        blank=True,
        default="",
        editable=False,
    )
    doc_identidade_content_type = models.CharField(
        max_length=64,
        blank=True,
        default="",
        editable=False,
    )
    doc_identidade_sha256 = models.CharField(max_length=64, blank=True, default="", editable=False)
    verificado_em = models.DateTimeField(null=True, blank=True)
    telefone_principal_encrypted = models.TextField(blank=True, default="", editable=False)
    telefone_secundario_encrypted = models.TextField(blank=True, default="", editable=False)
    cep_encrypted = models.TextField(blank=True, default="", editable=False)
    endereco_logradouro_encrypted = models.TextField(blank=True, default="", editable=False)
    endereco_numero_encrypted = models.TextField(blank=True, default="", editable=False)
    endereco_complemento_encrypted = models.TextField(blank=True, default="", editable=False)
    endereco_bairro_encrypted = models.TextField(blank=True, default="", editable=False)
    endereco_cidade = models.CharField(max_length=120, blank=True, default="")
    endereco_uf = models.CharField(max_length=2, blank=True, default="")
    contato_endereco_atualizado_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "inscricoes_candidato_profile"

    def __str__(self) -> str:
        return f"{self.nome_exibicao} ({self.cpf_mascarado})"

    @property
    def nome_exibicao(self) -> str:
        return self.nome_social.strip() or self.nome_completo

    @property
    def possui_foto(self) -> bool:
        return bool(self.foto_storage_key and self.foto_sha256)

    @property
    def possui_documento_foto(self) -> bool:
        return bool(self.doc_identidade_storage_key and self.doc_identidade_sha256)

    @property
    def cadastro_verificado(self) -> bool:
        return bool(self.possui_foto and self.possui_documento_foto and self.data_nascimento)

    @property
    def telefone_principal_formatado(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return format_brazil_phone(decrypt_sensitive_text(self.telefone_principal_encrypted))

    @property
    def telefone_secundario_formatado(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return format_brazil_phone(decrypt_sensitive_text(self.telefone_secundario_encrypted))

    @property
    def cep_formatado(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return format_brazil_cep(decrypt_sensitive_text(self.cep_encrypted))

    @property
    def endereco_logradouro(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return decrypt_sensitive_text(self.endereco_logradouro_encrypted)

    @property
    def endereco_numero(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return decrypt_sensitive_text(self.endereco_numero_encrypted)

    @property
    def endereco_complemento(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return decrypt_sensitive_text(self.endereco_complemento_encrypted)

    @property
    def endereco_bairro(self) -> str:
        if self.anonymized_at is not None:
            return ""
        return decrypt_sensitive_text(self.endereco_bairro_encrypted)

    @property
    def cadastro_contato_endereco_completo(self) -> bool:
        if self.anonymized_at is not None:
            return False
        return bool(
            self.telefone_principal_formatado
            and self.cep_formatado
            and len(self.endereco_logradouro.strip()) >= 3
            and self.endereco_numero.strip()
            and len(self.endereco_bairro.strip()) >= 2
            and len(self.endereco_cidade.strip()) >= 2
            and self.endereco_uf.strip().upper() in VALID_BRAZIL_UFS
        )

    @transaction.atomic
    def aplicar_contato_endereco(
        self,
        dados: CandidatoContatoEnderecoData,
        *,
        salvar: bool = True,
        registrar_auditoria: bool = False,
        actor_id: str = "",
    ) -> None:
        self.telefone_principal_encrypted = encrypt_sensitive_text(dados.telefone_principal_digits)
        self.telefone_secundario_encrypted = encrypt_sensitive_text(
            dados.telefone_secundario_digits
        )
        self.cep_encrypted = encrypt_sensitive_text(dados.cep_digits)
        self.endereco_logradouro_encrypted = encrypt_sensitive_text(dados.logradouro)
        self.endereco_numero_encrypted = encrypt_sensitive_text(dados.numero)
        self.endereco_complemento_encrypted = encrypt_sensitive_text(dados.complemento)
        self.endereco_bairro_encrypted = encrypt_sensitive_text(dados.bairro)
        self.endereco_cidade = dados.cidade
        self.endereco_uf = dados.uf
        self.contato_endereco_atualizado_em = timezone.now()

        if salvar:
            self.save(
                update_fields=[
                    "telefone_principal_encrypted",
                    "telefone_secundario_encrypted",
                    "cep_encrypted",
                    "endereco_logradouro_encrypted",
                    "endereco_numero_encrypted",
                    "endereco_complemento_encrypted",
                    "endereco_bairro_encrypted",
                    "endereco_cidade",
                    "endereco_uf",
                    "contato_endereco_atualizado_em",
                    "updated_at",
                ]
            )

        if registrar_auditoria:
            AuditLogEntry.objects.create(
                actor_id=actor_id or f"cand:{self.pk}",
                actor_role=SystemRole.CANDIDATO,
                action="CANDIDATE_CONTACT_ADDRESS_UPDATED",
                entity_type="CandidatoProfile",
                entity_id=str(self.pk),
                diff_payload={
                    "uf": dados.uf,
                    "cidade": dados.cidade,
                    "possui_telefone_secundario": bool(dados.telefone_secundario_digits),
                    "possui_complemento": bool(dados.complemento),
                    "contato_endereco_completo": True,
                },
            )

    def _sincronizar_selo_verificado(self) -> None:
        if self.cadastro_verificado and self.verificado_em is None:
            self.verificado_em = timezone.now()
        elif not self.cadastro_verificado and self.verificado_em is not None:
            self.verificado_em = None

    @transaction.atomic
    def salvar_foto_verificacao(
        self,
        *,
        file_bytes: bytes,
        persist_to_storage: bool = True,
    ) -> None:
        mime_type, ext, sha256_hex = validate_upload_magic_bytes(
            file_bytes,
            max_bytes=5 * 1024 * 1024,
        )
        if mime_type not in {"image/png", "image/jpeg"}:
            raise ValidationError("A foto do candidato deve estar em formato PNG ou JPEG.")

        opaque_key = f"candidatos/verificacao/foto/{uuid.uuid4()}.{ext}"
        if persist_to_storage:
            default_storage.save(opaque_key, ContentFile(file_bytes))

        self.foto_storage_key = opaque_key
        self.foto_content_type = mime_type
        self.foto_sha256 = sha256_hex
        self._sincronizar_selo_verificado()
        self.save(
            update_fields=[
                "foto_storage_key",
                "foto_content_type",
                "foto_sha256",
                "verificado_em",
                "updated_at",
            ]
        )
        AuditLogEntry.objects.create(
            actor_id=f"cand:{self.pk}",
            actor_role=SystemRole.CANDIDATO,
            action="CANDIDATE_PROFILE_PHOTO_UPLOADED",
            entity_type="CandidatoProfile",
            entity_id=str(self.pk),
            after_hash=sha256_hex,
            diff_payload={
                "content_type": mime_type,
                "tamanho_bytes": len(file_bytes),
                "cadastro_verificado": self.cadastro_verificado,
            },
        )

    @transaction.atomic
    def salvar_documento_com_foto(
        self,
        *,
        file_bytes: bytes,
        tipo_documento: str,
        persist_to_storage: bool = True,
    ) -> None:
        mime_type, ext, sha256_hex = validate_upload_magic_bytes(
            file_bytes,
            max_bytes=10 * 1024 * 1024,
        )
        tipos_aceitos = {"RG_CIN", "CNH", "PASSAPORTE", "CONSELHO_CLASSE", "CTPS"}
        tipo_norm = (tipo_documento or "RG_CIN").strip().upper()
        if tipo_norm not in tipos_aceitos:
            tipo_norm = "RG_CIN"

        opaque_key = f"candidatos/verificacao/identidade/{uuid.uuid4()}.{ext}"
        if persist_to_storage:
            default_storage.save(opaque_key, ContentFile(file_bytes))

        self.doc_identidade_tipo = tipo_norm
        self.doc_identidade_storage_key = opaque_key
        self.doc_identidade_content_type = mime_type
        self.doc_identidade_sha256 = sha256_hex
        self._sincronizar_selo_verificado()
        self.save(
            update_fields=[
                "doc_identidade_tipo",
                "doc_identidade_storage_key",
                "doc_identidade_content_type",
                "doc_identidade_sha256",
                "verificado_em",
                "updated_at",
            ]
        )
        AuditLogEntry.objects.create(
            actor_id=f"cand:{self.pk}",
            actor_role=SystemRole.CANDIDATO,
            action="CANDIDATE_ID_DOCUMENT_UPLOADED",
            entity_type="CandidatoProfile",
            entity_id=str(self.pk),
            after_hash=sha256_hex,
            diff_payload={
                "tipo_documento": tipo_norm,
                "content_type": mime_type,
                "tamanho_bytes": len(file_bytes),
                "cadastro_verificado": self.cadastro_verificado,
            },
        )

    @transaction.atomic
    def remover_artefato_verificacao(self, *, alvo: str) -> None:
        if alvo == "foto":
            prev_sha = self.foto_sha256
            self.foto_storage_key = ""
            self.foto_content_type = ""
            self.foto_sha256 = ""
        elif alvo == "documento":
            prev_sha = self.doc_identidade_sha256
            self.doc_identidade_tipo = ""
            self.doc_identidade_storage_key = ""
            self.doc_identidade_content_type = ""
            self.doc_identidade_sha256 = ""
        else:
            raise ValidationError("Alvo inválido para remoção de verificação.")

        self._sincronizar_selo_verificado()
        self.save()
        AuditLogEntry.objects.create(
            actor_id=f"cand:{self.pk}",
            actor_role=SystemRole.CANDIDATO,
            action="CANDIDATE_VERIFICATION_ITEM_REMOVED",
            entity_type="CandidatoProfile",
            entity_id=str(self.pk),
            before_hash=prev_sha,
            diff_payload={"item_removido": alvo, "cadastro_verificado": False},
        )

    def save(self, *args, **kwargs):
        if self.nome_completo:
            self.nome_completo = " ".join(self.nome_completo.split()).upper()
        if self.nome_social:
            self.nome_social = " ".join(self.nome_social.split()).upper()
        super().save(*args, **kwargs)

    @classmethod
    def criar_com_cpf(
        cls,
        *,
        nome_completo: str,
        cpf: str,
        email: str,
        data_nascimento: date,
        nome_social: str = "",
        dados_medicos: str = "",
        contato_endereco: CandidatoContatoEnderecoData | None = None,
        user=None,
    ) -> CandidatoProfile:
        clean_cpf = validate_cpf_digits(cpf)
        extra_kwargs: dict[str, object] = {}
        if contato_endereco is not None:
            extra_kwargs = {
                "telefone_principal_encrypted": encrypt_sensitive_text(
                    contato_endereco.telefone_principal_digits
                ),
                "telefone_secundario_encrypted": encrypt_sensitive_text(
                    contato_endereco.telefone_secundario_digits
                ),
                "cep_encrypted": encrypt_sensitive_text(contato_endereco.cep_digits),
                "endereco_logradouro_encrypted": encrypt_sensitive_text(
                    contato_endereco.logradouro
                ),
                "endereco_numero_encrypted": encrypt_sensitive_text(contato_endereco.numero),
                "endereco_complemento_encrypted": encrypt_sensitive_text(
                    contato_endereco.complemento
                ),
                "endereco_bairro_encrypted": encrypt_sensitive_text(contato_endereco.bairro),
                "endereco_cidade": contato_endereco.cidade,
                "endereco_uf": contato_endereco.uf,
                "contato_endereco_atualizado_em": timezone.now(),
            }
        return cls.objects.create(
            user=user,
            nome_completo=" ".join(nome_completo.split()).upper(),
            nome_social=" ".join(nome_social.split()).upper(),
            email=email.strip().lower(),
            cpf_hash=hash_cpf_lookup(clean_cpf),
            cpf_encrypted=encrypt_sensitive_text(clean_cpf),
            cpf_mascarado=mask_cpf(clean_cpf),
            data_nascimento=data_nascimento,
            dados_medicos_encrypted=encrypt_sensitive_text(dados_medicos),
            **extra_kwargs,
        )

    def revelar_cpf_autorizado(self, *, actor_role: str) -> str:
        allowed = {
            SystemRole.RH_ORGAO,
            SystemRole.AUDITOR_CONTROLE_INTERNO,
            SystemRole.FINANCEIRO,
        }
        if actor_role not in allowed:
            raise PermissionDenied("Papel não autorizado a descriptografar CPF completo.")
        return decrypt_sensitive_text(self.cpf_encrypted)

    @transaction.atomic
    def anonimizar_pos_retencao_legal(self, *, actor_id: str, actor_role: str) -> None:
        token = f"ANON-{uuid.uuid4().hex[:12]}"
        self.nome_completo = f"TITULAR ANONIMIZADO {token}"
        self.nome_social = ""
        self.email = f"{token.lower()}@anonimizado.s2projetos.invalid"
        self.cpf_encrypted = ""
        self.cpf_mascarado = "***.***.***-**"
        self.dados_medicos_encrypted = ""
        self.foto_storage_key = ""
        self.foto_content_type = ""
        self.foto_sha256 = ""
        self.doc_identidade_tipo = ""
        self.doc_identidade_storage_key = ""
        self.doc_identidade_content_type = ""
        self.doc_identidade_sha256 = ""
        self.verificado_em = None
        self.telefone_principal_encrypted = ""
        self.telefone_secundario_encrypted = ""
        self.cep_encrypted = ""
        self.endereco_logradouro_encrypted = ""
        self.endereco_numero_encrypted = ""
        self.endereco_complemento_encrypted = ""
        self.endereco_bairro_encrypted = ""
        self.endereco_cidade = ""
        self.endereco_uf = ""
        self.contato_endereco_atualizado_em = None
        self.anonymized_at = timezone.now()
        self.save()
        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="CANDIDATE_LGPD_ANONYMIZED",
            entity_type="CandidatoProfile",
            entity_id=str(self.pk),
            diff_payload={"anonymized_token": token},
        )


class InscricaoStatus(models.TextChoices):
    AGUARDANDO_PAGAMENTO = "AGUARDANDO_PAGAMENTO", "Aguardando Pagamento"
    ISENCAO_EM_ANALISE = "ISENCAO_EM_ANALISE", "Isenção em Análise"
    CONFIRMADA = "CONFIRMADA", "Inscrição Homologada/Confirmada"
    INDEFERIDA = "INDEFERIDA", "Indeferida"
    CANCELADA = "CANCELADA", "Cancelada"
    AUSENTE_ELIMINADO = "AUSENTE_ELIMINADO", "Ausente / Eliminado"


class StatusAnalise(models.TextChoices):
    PENDENTE = "PENDENTE", "Pendente"
    DEFERIDO = "DEFERIDO", "Deferido"
    INDEFERIDO = "INDEFERIDO", "Indeferido"


class Inscricao(SoftArchiveAuditModel):
    protocolo = models.CharField(max_length=36, unique=True, db_index=True)
    certame = models.ForeignKey(Certame, on_delete=models.PROTECT, related_name="inscricoes")
    cargo = models.ForeignKey(Cargo, on_delete=models.PROTECT, related_name="inscricoes")
    candidato = models.ForeignKey(
        CandidatoProfile,
        on_delete=models.PROTECT,
        related_name="inscricoes",
    )
    modalidade_solicitada = models.CharField(
        max_length=20,
        choices=ModalidadeVaga.choices,
        default=ModalidadeVaga.AMPLA_CONCORRENCIA,
    )
    concorre_pcd = models.BooleanField(default=False)
    concorre_cotas_raciais = models.BooleanField(default=False)
    pcd_deferido = models.BooleanField(default=False)
    cota_racial_deferida = models.BooleanField(default=False)
    respostas_formulario = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=32,
        choices=InscricaoStatus.choices,
        default=InscricaoStatus.AGUARDANDO_PAGAMENTO,
        db_index=True,
    )
    cci_storage_key = models.CharField(max_length=255, blank=True, default="")
    cci_sha256 = models.CharField(max_length=64, blank=True, default="")
    cci_emitido_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "inscricoes_inscricao"
        constraints = [
            models.UniqueConstraint(
                fields=["certame", "cargo", "candidato"],
                condition=models.Q(archived_at__isnull=True),
                name="uniq_candidato_cargo_no_certame",
            ),
        ]

    @transaction.atomic
    def excluir_administrativamente(
        self,
        *,
        motivo: str,
        actor_id: str,
        actor_role: str,
    ) -> None:
        """Arquiva administrativamente a inscrição sem afetar o cadastro do candidato (LGPD/TCE)."""
        motivo_limpo = (motivo or "").strip()
        if len(motivo_limpo) < 10:
            raise ValidationError(
                "Informe o motivo administrativo da exclusão com pelo menos 10 caracteres."
            )

        locked = (
            Inscricao.objects.select_for_update()
            .select_related("certame", "cargo", "candidato")
            .get(pk=self.pk)
        )
        if locked.archived_at is not None:
            raise ValidationError("Esta inscrição já foi excluída/arquivada anteriormente.")

        if locked.cobrancas.filter(status="PAGA", archived_at__isnull=True).exists():
            raise ValidationError(
                "Não é permitido excluir inscrição com pagamento já liquidado/conciliado. "
                "Realize o procedimento formal de estorno financeiro antes."
            )

        if locked.linhas_classificacao.filter(archived_at__isnull=True).exists():
            raise ValidationError(
                "Não é permitido excluir inscrição que já integra Snapshot Oficial "
                "de Classificação."
            )

        if locked.convocacoes.filter(archived_at__isnull=True).exists():
            raise ValidationError(
                "Não é permitido excluir inscrição vinculada a lote de convocação RH."
            )

        now = timezone.now()
        old_status = locked.status

        for cob in locked.cobrancas.select_for_update().filter(archived_at__isnull=True):
            if cob.status == "PENDENTE":
                cob.status = "CANCELADA"
            cob.archived_at = now
            cob.save(update_fields=["status", "archived_at", "updated_at"])

        for iso in SolicitacaoIsencao.objects.select_for_update().filter(
            inscricao_id=locked.pk,
            archived_at__isnull=True,
        ):
            iso.archived_at = now
            iso.save(update_fields=["archived_at", "updated_at"])

        for atend in locked.atendimentos_especializados.select_for_update().filter(
            archived_at__isnull=True
        ):
            atend.archived_at = now
            atend.save(update_fields=["archived_at", "updated_at"])

        for doc in locked.documentos.select_for_update().filter(archived_at__isnull=True):
            doc.archived_at = now
            doc.save(update_fields=["archived_at", "updated_at"])

        locked.status = InscricaoStatus.CANCELADA
        locked.archived_at = now
        locked.save(update_fields=["status", "archived_at", "updated_at"])

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="INSCRICAO_ARCHIVED_ADMIN",
            entity_type="Inscricao",
            entity_id=str(locked.pk),
            diff_payload={
                "protocolo": locked.protocolo,
                "certame_codigo": locked.certame.codigo,
                "cargo_codigo": locked.cargo.codigo,
                "previous_status": old_status,
                "new_status": InscricaoStatus.CANCELADA,
                "motivo": motivo_limpo,
            },
        )

        self.status = locked.status
        self.archived_at = locked.archived_at

    @classmethod
    @transaction.atomic
    def realizar_inscricao(
        cls,
        *,
        certame: Certame,
        cargo: Cargo,
        candidato: CandidatoProfile,
        modalidade_solicitada: str = ModalidadeVaga.AMPLA_CONCORRENCIA,
        solicitar_isencao: bool = False,
        respostas_formulario: dict | None = None,
        actor_id: str,
        correlation_id: str = "",
        now_override=None,
    ) -> Inscricao:
        if cargo.certame_id != certame.pk:
            raise ValidationError("O cargo informado não pertence ao certame selecionado.")

        if not getattr(certame, "visivel_externamente", True):
            raise ValidationError(
                "Este edital encontra-se temporariamente fora da visualização externa e não "
                "está recebendo novas inscrições neste momento."
            )

        etapa = (
            EtapaCronograma.objects.filter(
                certame=certame,
                codigo_etapa="INSCRICAO",
                superseded_by__isnull=True,
                archived_at__isnull=True,
            )
            .order_by("-inicio_em")
            .first()
        )
        ref_now = now_override or timezone.now()
        if etapa is None or not etapa.is_open(ref_now):
            raise ValidationError("Fora da janela oficial de inscrições deste certame.")

        initial_status = (
            InscricaoStatus.ISENCAO_EM_ANALISE
            if solicitar_isencao
            else InscricaoStatus.AGUARDANDO_PAGAMENTO
        )
        protocolo = f"INSC-{certame.codigo}-{uuid.uuid4().hex[:10].upper()}"
        inscricao = cls.objects.create(
            protocolo=protocolo,
            certame=certame,
            cargo=cargo,
            candidato=candidato,
            modalidade_solicitada=modalidade_solicitada,
            concorre_pcd=(modalidade_solicitada == ModalidadeVaga.PCD),
            concorre_cotas_raciais=(
                modalidade_solicitada
                in {
                    ModalidadeVaga.NEGROS_PPP,
                    ModalidadeVaga.INDIGENAS,
                    ModalidadeVaga.QUILOMBOLAS,
                }
            ),
            respostas_formulario=respostas_formulario or {},
            status=initial_status,
        )

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=SystemRole.CANDIDATO,
            action="INSCRICAO_CREATED",
            entity_type="Inscricao",
            entity_id=str(inscricao.pk),
            correlation_id=correlation_id,
            diff_payload={
                "protocolo": protocolo,
                "cargo_codigo": cargo.codigo,
                "modalidade": modalidade_solicitada,
                "status": initial_status,
            },
        )
        return inscricao


class SolicitacaoIsencao(SoftArchiveAuditModel):
    inscricao = models.OneToOneField(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="solicitacao_isencao",
    )
    hipotese_legal = models.CharField(max_length=80)
    status = models.CharField(
        max_length=20,
        choices=StatusAnalise.choices,
        default=StatusAnalise.PENDENTE,
    )
    parecer = models.TextField(blank=True, default="")
    analisado_por_id = models.CharField(max_length=64, blank=True, default="")
    analisado_em = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "inscricoes_solicitacao_isencao"

    @transaction.atomic
    def decidir(
        self,
        *,
        deferido: bool,
        parecer: str,
        actor_id: str,
        actor_role: str,
    ) -> None:
        locked_insc = Inscricao.objects.select_for_update().get(pk=self.inscricao_id)
        self.status = StatusAnalise.DEFERIDO if deferido else StatusAnalise.INDEFERIDO
        self.parecer = parecer
        self.analisado_por_id = actor_id
        self.analisado_em = timezone.now()
        self.save()

        locked_insc.status = (
            InscricaoStatus.CONFIRMADA if deferido else InscricaoStatus.AGUARDANDO_PAGAMENTO
        )
        locked_insc.save(update_fields=["status", "updated_at"])

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="ISENCAO_DECIDED",
            entity_type="SolicitacaoIsencao",
            entity_id=str(self.pk),
            diff_payload={"status": self.status, "inscricao_id": str(locked_insc.pk)},
        )


class AtendimentoEspecializado(SoftArchiveAuditModel):
    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="atendimentos_especializados",
    )
    tipo_recurso = models.CharField(max_length=120)
    descricao_necessidade_encrypted = models.TextField(blank=True, default="")
    status = models.CharField(
        max_length=20,
        choices=StatusAnalise.choices,
        default=StatusAnalise.PENDENTE,
    )
    parecer = models.TextField(blank=True, default="")
    analisado_por_id = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        db_table = "inscricoes_atendimento_especializado"


class CategoriaDocumento(models.TextChoices):
    COMPROVANTE_PAGAMENTO = "COMPROVANTE_PAGAMENTO", "Comprovante de Pagamento da Taxa"
    IDENTIDADE = "IDENTIDADE", "Documento Civil de Identificação"
    ISENCAO_CADUNICO = "ISENCAO_CADUNICO", "Comprovante de Isenção / CadÚnico"
    LAUDO_MEDICO_PCD = "LAUDO_MEDICO_PCD", "Laudo Médico Biopsicossocial (PcD)"
    HETEROIDENTIFICACAO = "HETEROIDENTIFICACAO", "Mídia de Heteroidentificação"
    TITULOS = "TITULOS", "Comprovante de Prova de Títulos"
    RECURSO = "RECURSO", "Anexo Fundamentado de Recurso"


SENSITIVE_DOC_CATEGORIES = frozenset(
    {
        CategoriaDocumento.ISENCAO_CADUNICO,
        CategoriaDocumento.LAUDO_MEDICO_PCD,
        CategoriaDocumento.HETEROIDENTIFICACAO,
    }
)


class DocumentoCandidato(SoftArchiveAuditModel):
    """Metadado de artefato armazenado exclusivamente no bucket privado `s2-docs-private`."""

    inscricao = models.ForeignKey(
        Inscricao,
        on_delete=models.PROTECT,
        related_name="documentos",
    )
    categoria = models.CharField(max_length=32, choices=CategoriaDocumento.choices)
    eh_dado_sensivel = models.BooleanField(default=False, db_index=True)
    storage_key = models.CharField(max_length=255, unique=True, editable=False)
    content_type = models.CharField(max_length=64, editable=False)
    tamanho_bytes = models.PositiveIntegerField(editable=False)
    arquivo_sha256 = models.CharField(max_length=64, editable=False)
    enviado_por_id = models.CharField(max_length=64, editable=False)

    class Meta:
        db_table = "inscricoes_documento_candidato"

    @classmethod
    @transaction.atomic
    def armazenar_upload_privado(
        cls,
        *,
        inscricao: Inscricao,
        categoria: str,
        file_bytes: bytes,
        actor_id: str,
        actor_role: str = SystemRole.CANDIDATO,
        persist_to_storage: bool = True,
    ) -> DocumentoCandidato:
        mime_type, ext, sha256_hex = validate_upload_magic_bytes(file_bytes)
        if categoria == CategoriaDocumento.TITULOS and mime_type != "application/pdf":
            raise ValidationError(
                "A Prova de Títulos exige envio de arquivo único em formato PDF (.pdf)."
            )
        opaque_key = build_opaque_s3_key(
            certame_id=str(inscricao.certame_id),
            category=categoria,
            ext=ext,
        )
        if persist_to_storage:
            default_storage.save(opaque_key, ContentFile(file_bytes))

        is_sensitive = categoria in SENSITIVE_DOC_CATEGORIES
        doc = cls.objects.create(
            inscricao=inscricao,
            categoria=categoria,
            eh_dado_sensivel=is_sensitive,
            storage_key=opaque_key,
            content_type=mime_type,
            tamanho_bytes=len(file_bytes),
            arquivo_sha256=sha256_hex,
            enviado_por_id=actor_id,
        )
        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="DOCUMENT_UPLOADED_PRIVATE",
            entity_type="DocumentoCandidato",
            entity_id=str(doc.pk),
            after_hash=sha256_hex,
            diff_payload={
                "inscricao_id": str(inscricao.pk),
                "categoria": categoria,
                "eh_dado_sensivel": is_sensitive,
                "tamanho_bytes": len(file_bytes),
                "sha256": sha256_hex,
            },
        )
        return doc

    def _assert_sensitive_doc_access(
        self,
        *,
        actor_role: str,
        is_owner: bool,
    ) -> None:
        if actor_role == SystemRole.CANDIDATO and not is_owner:
            raise PermissionDenied("Acesso bloqueado (anti-IDOR): documento pertence a outro CPF.")
        if not self.eh_dado_sensivel or is_owner:
            return

        if self.categoria == CategoriaDocumento.ISENCAO_CADUNICO:
            allowed = {
                SystemRole.GESTOR_EDITAL,
                SystemRole.HOMOLOGADOR,
                SystemRole.AUDITOR_CONTROLE_INTERNO,
            }
        else:
            allowed = {
                SystemRole.PERICIA_PCD,
                SystemRole.COMISSAO_COTAS,
                SystemRole.AUDITOR_CONTROLE_INTERNO,
            }
        if actor_role not in allowed:
            raise PermissionDenied(
                "Acesso a laudo/dado sensível restrito ao perfil autorizado ou titular (LGPD)."
            )

    @transaction.atomic
    def gerar_url_acesso_auditado(
        self,
        *,
        actor_id: str,
        actor_role: str,
        actor_candidato_id: uuid.UUID | None = None,
    ) -> str:
        """Valida RBAC/anti-IDOR, grava auditoria de leitura e retorna URL pré-assinada curta."""
        is_owner = (
            actor_candidato_id is not None
            and actor_candidato_id == self.inscricao.candidato_id
        )
        self._assert_sensitive_doc_access(actor_role=actor_role, is_owner=is_owner)

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="DOCUMENT_ACCESSED",
            entity_type="DocumentoCandidato",
            entity_id=str(self.pk),
            after_hash=self.arquivo_sha256,
            diff_payload={
                "categoria": self.categoria,
                "eh_dado_sensivel": self.eh_dado_sensivel,
                "ttl_seconds": settings.AWS_QUERYSTRING_EXPIRE,
            },
        )
        return default_storage.url(self.storage_key)

    @transaction.atomic
    def ler_bytes_auditado(
        self,
        *,
        actor_id: str,
        actor_role: str,
        actor_candidato_id: uuid.UUID | None = None,
    ) -> bytes:
        """Valida RBAC/anti-IDOR, grava auditoria e retorna os bytes do bucket privado."""
        is_owner = (
            actor_candidato_id is not None
            and actor_candidato_id == self.inscricao.candidato_id
        )
        self._assert_sensitive_doc_access(actor_role=actor_role, is_owner=is_owner)

        with default_storage.open(self.storage_key, "rb") as fp:
            raw_bytes = fp.read()

        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="DOCUMENT_ACCESSED",
            entity_type="DocumentoCandidato",
            entity_id=str(self.pk),
            after_hash=self.arquivo_sha256,
            diff_payload={
                "categoria": self.categoria,
                "eh_dado_sensivel": self.eh_dado_sensivel,
                "modo": "stream_privado_autenticado",
            },
        )
        return raw_bytes
