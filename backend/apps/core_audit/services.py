"""Serviços OOP de consulta paginada e cruzamento individualizado de perfis da Trilha de Auditoria.

Aplica SRP, OCP, ISP e DIP (Regra 05), minimização LGPD (Regra 01 — somente CPF mascarado,
sem expor dados médicos ou segredos) e proteção de Segregação de Funções / Correção às Cegas
(Invariante 5 — nunca desidentifica itens de avaliação cega).
"""

from __future__ import annotations

import math
import uuid
from dataclasses import dataclass, field
from datetime import datetime, time
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.db.models import Count, Q, QuerySet

from apps.accounts.models import RoleAssignment, SystemRole
from apps.convocacao.models import ItemConvocacao, LoteConvocacao
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import Cargo, Certame
from apps.financeiro.models import Cobranca
from apps.inscricoes.models import (
    CandidatoProfile,
    DocumentoCandidato,
    Inscricao,
    SolicitacaoIsencao,
)
from apps.recursos.models import RecursoAdministrativo

OFFICIAL_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()

PROFILE_KIND_CANDIDATO = "CANDIDATO"
PROFILE_KIND_STAFF = "OPERADOR_STAFF"
PROFILE_KIND_SYSTEM = "SISTEMA_AUTOMATIZADO"
PROFILE_KIND_UNLINKED = "NAO_VINCULADO"

PROFILE_KIND_LABELS: dict[str, str] = {
    PROFILE_KIND_CANDIDATO: "Candidato Cadastrado",
    PROFILE_KIND_STAFF: "Operador Administrativo (RBAC)",
    PROFILE_KIND_SYSTEM: "Processo Automatizado do Sistema",
    PROFILE_KIND_UNLINKED: "Ator sem Cadastro Ativo Vinculado",
}

ROLE_LABELS: dict[str, str] = dict(SystemRole.choices) | {
    "PLATFORM_BOOTSTRAP": "Bootstrap / Inicialização Oficial",
    "SYSTEM_WORKER": "Worker Assíncrono (Celery)",
    "PAYMENT_GATEWAY": "Gateway de Conciliação Financeira",
    "STAFF": "Operador Administrativo",
}

ACTION_LABELS: dict[str, str] = {
    "STAFF_AUTHENTICATED": "Autenticação de Operador na Gestão Interna",
    "CANDIDATE_ACCOUNT_REGISTERED": "Cadastro Inicial de Conta de Candidato",
    "CANDIDATE_AUTHENTICATED": "Autenticação de Candidato no Portal",
    "CANDIDATE_CONTACT_ADDRESS_UPDATED": (
        "Atualização de Endereço Residencial e Contato do Candidato"
    ),
    "CANDIDATE_PROFILE_PHOTO_UPLOADED": "Envio de Foto de Identificação do Candidato",
    "CANDIDATE_ID_DOCUMENT_UPLOADED": "Envio de Documento Oficial com Foto",
    "CANDIDATE_VERIFICATION_ITEM_REMOVED": "Remoção de Item de Verificação Cadastral",
    "CANDIDATE_LGPD_ANONYMIZED": "Anonimização Legal LGPD de Perfil",
    "INSCRICAO_CREATED": "Protocolo de Nova Inscrição em Certame",
    "INSCRICAO_ARCHIVED_ADMIN": "Exclusão / Arquivamento Administrativo de Inscrição",
    "ISENCAO_DECIDED": "Decisão Administrativa sobre Pedido de Isenção",
    "ISENCAO_BATCH_DECIDED": "Decisão em Lote de Solicitações de Isenção",
    "DOCUMENT_UPLOADED_PRIVATE": "Upload Criptografado no Cofre Privado (LGPD)",
    "DOCUMENT_ACCESSED": "Leitura Auditada de Documento Privado",
    "CCI_ISSUED": "Emissão de Cartão de Confirmação de Inscrição (CCI)",
    "PAYMENT_CONFIRMED": "Liquidação de Pagamento via Webhook Bancário",
    "PAYMENT_RECEIPT_APPROVED": "Aprovação Manual de Comprovante Financeiro",
    "PAYMENT_RECEIPT_REJECTED": "Rejeição Fundamentada de Comprovante Financeiro",
    "EDITAL_PDF_ANALYZED": "Extração e Análise Normativa de PDF de Edital",
    "ORGAO_CREATED": "Cadastro de Órgão Público Contratante",
    "CERTAME_DRAFT_CREATED": "Criação de Rascunho de Certame",
    "CERTAME_UPDATED": "Edição Versionada de Dados do Certame",
    "CERTAME_PUBLISHED_EDITED": "Retificação / Ajuste Auditado em Edital Publicado",
    "CERTAME_STATUS_CHANGED": "Transição Oficial de Status do Certame",
    "CERTAME_EXTERNAL_VISIBILITY_CHANGED": "Alteração de Disponibilidade Externa do Edital",
    "CRONOGRAMA_INSCRICAO_OPENED_NOW": "Antecipação Auditada da Abertura de Inscrições",
    "EDITAL_RECTIFIED": "Publicação de Retificação Normativa de Edital",
    "GABARITO_PUBLISHED": "Publicação Homologada de Gabarito Oficial",
    "BLIND_BATCH_GENERATED": "Geração de Lote Desidentificado (Correção às Cegas)",
    "BLIND_SCORE_RECORDED": "Lançamento de Nota em Correção às Cegas",
    "BLIND_ENVELOPE_OPENED": "Abertura Homologada de Identificação Pós-Correção",
    "QUOTA_COMMISSION_DECIDED": "Parecer de Comissão de Heteroidentificação / PcD",
    "CLASSIFICATION_SNAPSHOT_GENERATED": "Geração de Snapshot Determinístico de Classificação",
    "APPEAL_SUBMITTED": "Interposição de Recurso Administrativo",
    "APPEAL_DECIDED": "Julgamento e Decisão de Recurso Administrativo",
    "CONVOCATION_BATCH_CREATED": "Abertura de Lote Oficial de Convocação RH",
    "CONVOCATION_STATUS_CHANGED": "Atualização de Situação de Candidato Convocado",
    "QUOTA_SEAT_REVERTED_TO_AC": "Reversão Legal de Vaga Reservada para Ampla Concorrência",
    "RELEASED_TO_NEXT_CANDIDATE": "Convocação Automática do Próximo Classificado",
    "RH_EXPORT_GENERATED": "Exportação Criptografada de Pacote Privado ao RH",
    "PRODUCTION_RBAC_BOOTSTRAPPED": "Provisionamento Inicial de Perfis RBAC",
    "REAL_PDF_BASELINE_SEEDED": "Carga Normativa Inicial de Edital Homologado",
    "LEGACY_DEMO_CERTAME_ARCHIVED": "Arquivamento Auditado de Certame Demonstrativo",
    "MARKETING_CONFIG_UPDATED": "Atualização de Dados Oficiais e Tags de Marketing",
    "MARKETING_PUBLICACAO_CREATED": "Criação de Notícia / Campanha do Hero",
    "MARKETING_PUBLICACAO_UPDATED": "Edição de Notícia / Campanha do Hero",
    "MARKETING_PUBLICACAO_VISIBILITY_CHANGED": "Alteração de Disponibilidade de Notícia/Campanha",
    "MARKETING_PUBLICACAO_ARCHIVED": "Arquivamento de Notícia / Campanha de Marketing",
    "B2G_PROPOSAL_REQUESTED": "Solicitação Institucional de Proposta por Órgão Público",
    "B2G_PROPOSAL_STATUS_CHANGED": "Atualização de Atendimento B2G de Órgão Público",
}

ENTITY_TYPE_LABELS: dict[str, str] = {
    "StaffSession": "Sessão Administrativa (Gestão)",
    "CandidatoProfile": "Perfil de Candidato",
    "Inscricao": "Inscrição de Candidato",
    "SolicitacaoIsencao": "Solicitação de Isenção",
    "DocumentoCandidato": "Documento Privado (s2-docs-private)",
    "Cobranca": "Cobrança / Taxa de Inscrição",
    "Certame": "Edital / Certame",
    "Cargo": "Cargo do Edital",
    "EtapaCronograma": "Etapa do Cronograma Oficial",
    "Retificacao": "Retificação de Edital",
    "OrgaoContratante": "Órgão Público Contratante",
    "EditalPdfStaging": "Análise Prévia de PDF",
    "GabaritoOficial": "Gabarito Oficial",
    "AvaliacaoCegaItem": "Prova Desidentificada (Correção Cega)",
    "ParecerComissaoEspecial": "Parecer de Comissão Especial",
    "ClassificationSnapshot": "Snapshot Oficial de Classificação",
    "RecursoAdministrativo": "Recurso Administrativo",
    "LoteConvocacao": "Lote de Convocação RH",
    "ItemConvocacao": "Convocação Individual de Vaga",
    "SystemBootstrap": "Inicialização da Plataforma",
    "ConfiguracaoInstitucionalMarketing": "Dados Oficiais & Configuração de Marketing",
    "PublicacaoMarketing": "Notícia / Campanha do Hero",
    "SolicitacaoPropostaOrgao": "Solicitação B2G de Órgão Público",
}

SYSTEM_ACTOR_DESCRIPTIONS: dict[str, tuple[str, str]] = {
    "system:bootstrap_producao": (
        "Motor de Provisionamento RBAC",
        "Rotina interna de inicialização segura de grupos e operadores",
    ),
    "system:seed_inicial": (
        "Motor de Carga Normativa Inicial",
        "Rotina oficial de parametrização inaugural de certames",
    ),
    "worker:celery": (
        "Worker Assíncrono Celery",
        "Fila transacional idempotente em segundo plano (emissão CCI / tarefas)",
    ),
}

DOC_IDENTIDADE_TIPO_LABELS: dict[str, str] = {
    "RG_CIN": "RG / Carteira de Identidade Nacional (CIN)",
    "CNH": "CNH — Carteira Nacional de Habilitação",
    "CONSELHO_CLASSE": "Carteira de Conselho Profissional (OAB, CREF, CRM, etc.)",
    "CTPS": "Carteira de Trabalho (CTPS)",
    "PASSAPORTE": "Passaporte Brasileiro Vigente",
}


def translate_doc_identidade_label(tipo_code: str) -> str:
    if not tipo_code:
        return ""
    return DOC_IDENTIDADE_TIPO_LABELS.get(
        tipo_code.strip().upper(),
        tipo_code.replace("_", " ").title(),
    )


def _try_parse_uuid(raw_value: str) -> uuid.UUID | None:
    if not raw_value:
        return None
    try:
        return uuid.UUID(str(raw_value).strip())
    except (ValueError, TypeError, AttributeError):
        return None


def format_datetime_brt(dt: datetime | None) -> tuple[str, str, str, str]:
    """Converte timestamp para `America/Sao_Paulo` retornando (iso, data, hora, extenso)."""
    if dt is None:
        return "", "", "", ""
    brt = dt.astimezone(OFFICIAL_TZ)
    return (
        brt.isoformat(),
        brt.strftime("%d/%m/%Y"),
        brt.strftime("%H:%M:%S"),
        brt.strftime("%d/%m/%Y às %H:%M:%S"),
    )


def translate_role_label(role_code: str) -> str:
    if not role_code:
        return "Não informado"
    return ROLE_LABELS.get(role_code, role_code.replace("_", " ").title())


def translate_action_label(action_code: str) -> str:
    if not action_code:
        return "Ato Administrativo"
    return ACTION_LABELS.get(action_code, action_code.replace("_", " ").title())


def translate_entity_label(entity_type: str) -> str:
    if not entity_type:
        return "Entidade"
    return ENTITY_TYPE_LABELS.get(entity_type, entity_type)


@dataclass(frozen=True)
class ResolvedAuditUserProfile:
    """Value Object imutável que cruza um `actor_id` com o cadastro real de usuário no banco."""

    actor_id: str
    profile_kind: str
    profile_kind_label: str
    is_registered_user: bool
    registered_user_id: str
    display_name: str
    secondary_identifier: str
    email: str
    cpf_mascarado: str
    active_account: bool
    cadastro_verificado: bool | None
    verificado_em_brt: str
    verificacao_candidato_id: str = ""
    possui_foto_verificacao: bool = False
    foto_verificacao_sha256: str = ""
    possui_documento_verificacao: bool = False
    doc_identidade_tipo: str = ""
    doc_identidade_tipo_label: str = ""
    doc_identidade_content_type: str = ""
    doc_identidade_sha256: str = ""
    registered_roles: list[str] = field(default_factory=list)
    registered_roles_labels: list[str] = field(default_factory=list)
    registered_at_brt: str = ""
    last_login_brt: str = ""
    anonymized_lgpd: bool = False
    total_audit_events: int = 0


@dataclass(frozen=True)
class ResolvedAuditTargetContext:
    """Value Object com o resumo legível da entidade afetada e eventual candidato titular."""

    entity_type: str
    entity_label: str
    entity_id: str
    summary: str
    linked_candidato_actor_id: str = ""
    linked_candidato_id: str = ""
    linked_candidato_nome: str = ""
    linked_candidato_cpf_mascarado: str = ""
    linked_candidato_verificado: bool | None = None
    linked_candidato_verificado_em_brt: str = ""
    linked_candidato_possui_foto: bool = False
    linked_candidato_foto_sha256: str = ""
    linked_candidato_possui_documento: bool = False
    linked_candidato_doc_tipo_label: str = ""
    linked_candidato_doc_sha256: str = ""
    linked_protocolo: str = ""
    linked_certame_codigo: str = ""


@dataclass(frozen=True)
class EnrichedAuditRecord:
    """Registro `AuditLogEntry` enriquecido com data/hora BRT e cruzamento de perfil."""

    entry: AuditLogEntry
    occurred_at_iso: str
    occurred_at_brt_iso: str
    data_brt: str
    hora_brt: str
    data_hora_brt: str
    actor_role_label: str
    action_label: str
    actor_profile: ResolvedAuditUserProfile
    target_context: ResolvedAuditTargetContext


@dataclass(frozen=True)
class PaginatedAuditResult:
    """Resultado paginado de registros de auditoria com estatísticas de perfis."""

    items: list[EnrichedAuditRecord]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_previous: bool
    has_next: bool
    total_geral: int
    atores_candidatos_distintos: int
    atores_operadores_distintos: int
    perfil_individualizado: ResolvedAuditUserProfile | None


class AuditProfileCrossResolver:
    """Resolve em lote (O(1) SQL) o cruzamento entre `AuditLogEntry` e perfis cadastrados."""

    def resolve_actors_in_bulk(
        self,
        actor_ids: list[str],
    ) -> dict[str, ResolvedAuditUserProfile]:
        unique_ids = sorted({a for a in actor_ids if a})
        if not unique_ids:
            return {}

        cand_uuid_by_actor: dict[str, uuid.UUID] = {}
        staff_uname_by_actor: dict[str, str] = {}

        for raw_actor in unique_ids:
            lower = raw_actor.lower()
            if lower.startswith("cand:") or lower.startswith("candidato:"):
                _, _, suffix = raw_actor.partition(":")
                parsed_uuid = _try_parse_uuid(suffix)
                if parsed_uuid is not None:
                    cand_uuid_by_actor[raw_actor] = parsed_uuid
            elif lower.startswith("staff:") or lower.startswith("user:"):
                _, _, uname = raw_actor.partition(":")
                if uname.strip():
                    staff_uname_by_actor[raw_actor] = uname.strip()

        # 1. Contagem total de eventos por actor_id na trilha inteira (1 GROUP BY query)
        counts_map: dict[str, int] = {
            row["actor_id"]: row["total"]
            for row in (
                AuditLogEntry.objects.filter(actor_id__in=unique_ids)
                .values("actor_id")
                .annotate(total=Count("id"))
            )
        }

        # 2. Carga em lote de CandidatoProfile + auth.User vinculado
        candidatos_by_uuid: dict[uuid.UUID, CandidatoProfile] = {}
        if cand_uuid_by_uuid_vals := set(cand_uuid_by_actor.values()):
            for perfil in CandidatoProfile.objects.select_related("user").filter(
                pk__in=cand_uuid_by_uuid_vals
            ):
                candidatos_by_uuid[perfil.pk] = perfil

        # 3. Carga em lote de Operadores Staff (auth.User + RoleAssignment ativos + eventual perfil)
        users_by_username: dict[str, object] = {}
        roles_by_user_id: dict[int, list[str]] = {}
        staff_cand_by_user_id: dict[int, CandidatoProfile] = {}
        if staff_usernames := set(staff_uname_by_actor.values()):
            staff_users = list(User.objects.filter(username__in=staff_usernames))
            user_ids: list[int] = []
            for u in staff_users:
                users_by_username[u.username] = u
                user_ids.append(u.pk)
            if user_ids:
                for cp in CandidatoProfile.objects.filter(
                    user_id__in=user_ids,
                    archived_at__isnull=True,
                ):
                    if cp.user_id is not None:
                        staff_cand_by_user_id[cp.user_id] = cp
                for ra in (
                    RoleAssignment.objects.filter(
                        user_id__in=user_ids,
                        active=True,
                        archived_at__isnull=True,
                    )
                    .exclude(role=SystemRole.CANDIDATO)
                    .order_by("role")
                ):
                    roles_by_user_id.setdefault(ra.user_id, [])
                    if ra.role not in roles_by_user_id[ra.user_id]:
                        roles_by_user_id[ra.user_id].append(ra.role)

        resolved: dict[str, ResolvedAuditUserProfile] = {}
        for actor_id in unique_ids:
            total_events = counts_map.get(actor_id, 0)
            if actor_id in cand_uuid_by_actor:
                cand_obj = candidatos_by_uuid.get(cand_uuid_by_actor[actor_id])
                if cand_obj is not None:
                    resolved[actor_id] = self._build_candidate_profile(
                        actor_id=actor_id,
                        perfil=cand_obj,
                        total_events=total_events,
                    )
                else:
                    resolved[actor_id] = self._build_unlinked_profile(
                        actor_id=actor_id,
                        hint="Candidato não localizado na base cadastral atual",
                        total_events=total_events,
                    )
            elif actor_id in staff_uname_by_actor:
                uname = staff_uname_by_actor[actor_id]
                user_obj = users_by_username.get(uname)
                if user_obj is not None:
                    resolved[actor_id] = self._build_staff_profile(
                        actor_id=actor_id,
                        user_obj=user_obj,
                        roles=roles_by_user_id.get(user_obj.pk, []),
                        linked_candidato=staff_cand_by_user_id.get(user_obj.pk),
                        total_events=total_events,
                    )
                else:
                    resolved[actor_id] = self._build_unlinked_profile(
                        actor_id=actor_id,
                        hint=f"Operador @{uname} sem conta ativa na base atual",
                        total_events=total_events,
                    )
            elif self._is_system_actor(actor_id):
                resolved[actor_id] = self._build_system_profile(
                    actor_id=actor_id,
                    total_events=total_events,
                )
            else:
                resolved[actor_id] = self._build_unlinked_profile(
                    actor_id=actor_id,
                    hint="Identificador externo ou legado sem vínculo direto",
                    total_events=total_events,
                )

        return resolved

    def resolve_single_actor(self, actor_id: str) -> ResolvedAuditUserProfile | None:
        cleaned = (actor_id or "").strip()
        if not cleaned:
            return None
        return self.resolve_actors_in_bulk([cleaned]).get(cleaned)

    def resolve_targets_in_bulk(
        self,
        entries: list[AuditLogEntry],
    ) -> dict[int, ResolvedAuditTargetContext]:
        """Cruza as entidades auditadas com Certames, Protocolos e Candidatos titulares."""
        if not entries:
            return {}

        uuids_by_type: dict[str, set[uuid.UUID]] = {}
        staff_session_uids: set[int] = set()

        for e in entries:
            if e.entity_type == "StaffSession":
                if e.entity_id.isdigit():
                    staff_session_uids.add(int(e.entity_id))
                continue
            parsed = _try_parse_uuid(e.entity_id)
            if parsed is not None:
                uuids_by_type.setdefault(e.entity_type, set()).add(parsed)

        cand_map: dict[uuid.UUID, CandidatoProfile] = {}
        if cand_ids := uuids_by_type.get("CandidatoProfile"):
            cand_map = {c.pk: c for c in CandidatoProfile.objects.filter(pk__in=cand_ids)}

        insc_map: dict[uuid.UUID, Inscricao] = {}
        if insc_ids := uuids_by_type.get("Inscricao"):
            insc_map = {
                i.pk: i
                for i in Inscricao.objects.select_related(
                    "candidato", "certame", "cargo"
                ).filter(pk__in=insc_ids)
            }

        isencao_map: dict[uuid.UUID, SolicitacaoIsencao] = {}
        if isen_ids := uuids_by_type.get("SolicitacaoIsencao"):
            isencao_map = {
                s.pk: s
                for s in SolicitacaoIsencao.objects.select_related(
                    "inscricao", "inscricao__candidato", "inscricao__certame"
                ).filter(pk__in=isen_ids)
            }

        doc_map: dict[uuid.UUID, DocumentoCandidato] = {}
        if doc_ids := uuids_by_type.get("DocumentoCandidato"):
            doc_map = {
                d.pk: d
                for d in DocumentoCandidato.objects.select_related(
                    "inscricao", "inscricao__candidato", "inscricao__certame"
                ).filter(pk__in=doc_ids)
            }

        cobranca_map: dict[uuid.UUID, Cobranca] = {}
        if cob_ids := uuids_by_type.get("Cobranca"):
            cobranca_map = {
                c.pk: c
                for c in Cobranca.objects.select_related(
                    "inscricao", "inscricao__candidato", "inscricao__certame"
                ).filter(pk__in=cob_ids)
            }

        recurso_map: dict[uuid.UUID, RecursoAdministrativo] = {}
        if rec_ids := uuids_by_type.get("RecursoAdministrativo"):
            recurso_map = {
                r.pk: r
                for r in RecursoAdministrativo.objects.select_related(
                    "inscricao", "inscricao__candidato", "inscricao__certame"
                ).filter(pk__in=rec_ids)
            }

        item_conv_map: dict[uuid.UUID, ItemConvocacao] = {}
        if ic_ids := uuids_by_type.get("ItemConvocacao"):
            item_conv_map = {
                ic.pk: ic
                for ic in ItemConvocacao.objects.select_related(
                    "lote",
                    "cargo",
                    "cargo__certame",
                    "inscricao",
                    "inscricao__candidato",
                ).filter(pk__in=ic_ids)
            }

        lote_conv_map: dict[uuid.UUID, LoteConvocacao] = {}
        if lc_ids := uuids_by_type.get("LoteConvocacao"):
            lote_conv_map = {
                lc.pk: lc
                for lc in LoteConvocacao.objects.select_related(
                    "cargo", "cargo__certame"
                ).filter(pk__in=lc_ids)
            }

        certame_map: dict[uuid.UUID, Certame] = {}
        if cert_ids := uuids_by_type.get("Certame"):
            certame_map = {c.pk: c for c in Certame.objects.filter(pk__in=cert_ids)}

        cargo_map: dict[uuid.UUID, Cargo] = {}
        if cargo_ids := uuids_by_type.get("Cargo"):
            cargo_map = {
                cg.pk: cg
                for cg in Cargo.objects.select_related("certame").filter(pk__in=cargo_ids)
            }

        session_users: dict[int, object] = {}
        if staff_session_uids:
            session_users = {u.pk: u for u in User.objects.filter(pk__in=staff_session_uids)}

        results: dict[int, ResolvedAuditTargetContext] = {}
        for e in entries:
            results[e.id] = self._describe_target(
                entry=e,
                cand_map=cand_map,
                insc_map=insc_map,
                isencao_map=isencao_map,
                doc_map=doc_map,
                cobranca_map=cobranca_map,
                recurso_map=recurso_map,
                item_conv_map=item_conv_map,
                lote_conv_map=lote_conv_map,
                certame_map=certame_map,
                cargo_map=cargo_map,
                session_users=session_users,
            )
        return results

    @staticmethod
    def _is_system_actor(actor_id: str) -> bool:
        lower = actor_id.lower()
        return (
            lower.startswith("system:")
            or lower.startswith("worker:")
            or lower.startswith("webhook:")
        )

    @staticmethod
    def _build_candidate_profile(
        *,
        actor_id: str,
        perfil: CandidatoProfile,
        total_events: int,
    ) -> ResolvedAuditUserProfile:
        anonymized = perfil.anonymized_at is not None
        display_name = (
            "[Titular Anonimizado LGPD]" if anonymized else perfil.nome_exibicao
        )
        _, _, _, reg_ext = format_datetime_brt(perfil.created_at)
        _, _, _, verif_ext = format_datetime_brt(perfil.verificado_em)
        last_login_dt = getattr(perfil.user, "last_login", None) if perfil.user_id else None
        _, _, _, login_ext = format_datetime_brt(last_login_dt)
        is_active = (
            bool(perfil.user.is_active) if perfil.user_id else (perfil.archived_at is None)
        )
        has_foto = (not anonymized) and perfil.possui_foto
        has_doc = (not anonymized) and perfil.possui_documento_foto
        return ResolvedAuditUserProfile(
            actor_id=actor_id,
            profile_kind=PROFILE_KIND_CANDIDATO,
            profile_kind_label=PROFILE_KIND_LABELS[PROFILE_KIND_CANDIDATO],
            is_registered_user=True,
            registered_user_id=str(perfil.pk),
            display_name=display_name,
            secondary_identifier=f"CPF {perfil.cpf_mascarado}",
            email="" if anonymized else perfil.email,
            cpf_mascarado=perfil.cpf_mascarado,
            active_account=is_active and not anonymized,
            cadastro_verificado=False if anonymized else perfil.cadastro_verificado,
            verificado_em_brt="" if anonymized else verif_ext,
            verificacao_candidato_id="" if anonymized else str(perfil.pk),
            possui_foto_verificacao=has_foto,
            foto_verificacao_sha256=perfil.foto_sha256 if has_foto else "",
            possui_documento_verificacao=has_doc,
            doc_identidade_tipo=perfil.doc_identidade_tipo if has_doc else "",
            doc_identidade_tipo_label=(
                translate_doc_identidade_label(perfil.doc_identidade_tipo) if has_doc else ""
            ),
            doc_identidade_content_type=perfil.doc_identidade_content_type if has_doc else "",
            doc_identidade_sha256=perfil.doc_identidade_sha256 if has_doc else "",
            registered_roles=[SystemRole.CANDIDATO],
            registered_roles_labels=[translate_role_label(SystemRole.CANDIDATO)],
            registered_at_brt=reg_ext,
            last_login_brt=login_ext,
            anonymized_lgpd=anonymized,
            total_audit_events=total_events,
        )

    @staticmethod
    def _build_staff_profile(
        *,
        actor_id: str,
        user_obj,
        roles: list[str],
        linked_candidato: CandidatoProfile | None = None,
        total_events: int,
    ) -> ResolvedAuditUserProfile:
        full_name = (user_obj.get_full_name() or "").strip()
        display_name = (
            f"{full_name} (@{user_obj.username})" if full_name else f"@{user_obj.username}"
        )
        _, _, _, joined_ext = format_datetime_brt(getattr(user_obj, "date_joined", None))
        _, _, _, login_ext = format_datetime_brt(getattr(user_obj, "last_login", None))

        verif_cand_id = ""
        verif_flag: bool | None = None
        verif_em_ext = ""
        has_foto = False
        foto_sha = ""
        has_doc = False
        doc_tipo = ""
        doc_tipo_lbl = ""
        doc_mime = ""
        doc_sha = ""
        if linked_candidato is not None and linked_candidato.anonymized_at is None:
            verif_cand_id = str(linked_candidato.pk)
            verif_flag = linked_candidato.cadastro_verificado
            _, _, _, verif_em_ext = format_datetime_brt(linked_candidato.verificado_em)
            has_foto = linked_candidato.possui_foto
            foto_sha = linked_candidato.foto_sha256 if has_foto else ""
            has_doc = linked_candidato.possui_documento_foto
            doc_tipo = linked_candidato.doc_identidade_tipo if has_doc else ""
            doc_tipo_lbl = translate_doc_identidade_label(doc_tipo) if has_doc else ""
            doc_mime = linked_candidato.doc_identidade_content_type if has_doc else ""
            doc_sha = linked_candidato.doc_identidade_sha256 if has_doc else ""

        return ResolvedAuditUserProfile(
            actor_id=actor_id,
            profile_kind=PROFILE_KIND_STAFF,
            profile_kind_label=PROFILE_KIND_LABELS[PROFILE_KIND_STAFF],
            is_registered_user=True,
            registered_user_id=str(user_obj.pk),
            display_name=display_name,
            secondary_identifier=f"Login: {user_obj.username}",
            email=user_obj.email or "",
            cpf_mascarado="",
            active_account=bool(user_obj.is_active),
            cadastro_verificado=verif_flag,
            verificado_em_brt=verif_em_ext,
            verificacao_candidato_id=verif_cand_id,
            possui_foto_verificacao=has_foto,
            foto_verificacao_sha256=foto_sha,
            possui_documento_verificacao=has_doc,
            doc_identidade_tipo=doc_tipo,
            doc_identidade_tipo_label=doc_tipo_lbl,
            doc_identidade_content_type=doc_mime,
            doc_identidade_sha256=doc_sha,
            registered_roles=roles,
            registered_roles_labels=[translate_role_label(r) for r in roles],
            registered_at_brt=joined_ext,
            last_login_brt=login_ext,
            anonymized_lgpd=False,
            total_audit_events=total_events,
        )

    @staticmethod
    def _build_system_profile(
        *,
        actor_id: str,
        total_events: int,
    ) -> ResolvedAuditUserProfile:
        if actor_id in SYSTEM_ACTOR_DESCRIPTIONS:
            name, desc = SYSTEM_ACTOR_DESCRIPTIONS[actor_id]
        elif actor_id.lower().startswith("webhook:"):
            provider = actor_id.partition(":")[2] or "bancario"
            name = f"Webhook Financeiro ({provider.upper()})"
            desc = "Notificação criptográfica assinada de liquidação bancária"
        else:
            name = f"Serviço Interno ({actor_id})"
            desc = "Rotina automatizada do motor Python/Django"

        return ResolvedAuditUserProfile(
            actor_id=actor_id,
            profile_kind=PROFILE_KIND_SYSTEM,
            profile_kind_label=PROFILE_KIND_LABELS[PROFILE_KIND_SYSTEM],
            is_registered_user=False,
            registered_user_id="",
            display_name=name,
            secondary_identifier=desc,
            email="",
            cpf_mascarado="",
            active_account=True,
            cadastro_verificado=None,
            verificado_em_brt="",
            registered_roles=[],
            registered_roles_labels=[],
            registered_at_brt="",
            last_login_brt="",
            anonymized_lgpd=False,
            total_audit_events=total_events,
        )

    @staticmethod
    def _build_unlinked_profile(
        *,
        actor_id: str,
        hint: str,
        total_events: int,
    ) -> ResolvedAuditUserProfile:
        return ResolvedAuditUserProfile(
            actor_id=actor_id,
            profile_kind=PROFILE_KIND_UNLINKED,
            profile_kind_label=PROFILE_KIND_LABELS[PROFILE_KIND_UNLINKED],
            is_registered_user=False,
            registered_user_id="",
            display_name=actor_id,
            secondary_identifier=hint,
            email="",
            cpf_mascarado="",
            active_account=False,
            cadastro_verificado=None,
            verificado_em_brt="",
            registered_roles=[],
            registered_roles_labels=[],
            registered_at_brt="",
            last_login_brt="",
            anonymized_lgpd=False,
            total_audit_events=total_events,
        )

    @staticmethod
    def _describe_target(
        *,
        entry: AuditLogEntry,
        cand_map: dict[uuid.UUID, CandidatoProfile],
        insc_map: dict[uuid.UUID, Inscricao],
        isencao_map: dict[uuid.UUID, SolicitacaoIsencao],
        doc_map: dict[uuid.UUID, DocumentoCandidato],
        cobranca_map: dict[uuid.UUID, Cobranca],
        recurso_map: dict[uuid.UUID, RecursoAdministrativo],
        item_conv_map: dict[uuid.UUID, ItemConvocacao],
        lote_conv_map: dict[uuid.UUID, LoteConvocacao],
        certame_map: dict[uuid.UUID, Certame],
        cargo_map: dict[uuid.UUID, Cargo],
        session_users: dict[int, object],
    ) -> ResolvedAuditTargetContext:
        etype = entry.entity_type
        elabel = translate_entity_label(etype)
        eid = entry.entity_id

        # Invariante 5 (SoD / Correção às Cegas): nunca desidentificar prova cega
        if etype == "AvaliacaoCegaItem":
            return ResolvedAuditTargetContext(
                entity_type=etype,
                entity_label=elabel,
                entity_id=eid,
                summary=f"Token Cego #{eid[:12]} (Identidade protegida por SoD)",
            )

        if etype == "StaffSession" and eid.isdigit():
            u = session_users.get(int(eid))
            if u is not None:
                return ResolvedAuditTargetContext(
                    entity_type=etype,
                    entity_label=elabel,
                    entity_id=eid,
                    summary=f"Conta administrativa @{u.username} (ID #{u.pk})",
                )

        parsed = _try_parse_uuid(eid)
        if parsed is None:
            return ResolvedAuditTargetContext(
                entity_type=etype,
                entity_label=elabel,
                entity_id=eid,
                summary=f"{elabel} ({eid[:16]})",
            )

        if etype == "CandidatoProfile" and (cand := cand_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_candidato(
                etype=etype,
                elabel=elabel,
                eid=eid,
                cand=cand,
            )

        if etype == "Inscricao" and (insc := insc_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_inscricao(
                etype=etype,
                elabel=elabel,
                eid=eid,
                insc=insc,
                prefix=f"Protocolo {insc.protocolo} • Cargo {insc.cargo.codigo}",
            )

        if etype == "SolicitacaoIsencao" and (isen := isencao_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_inscricao(
                etype=etype,
                elabel=elabel,
                eid=eid,
                insc=isen.inscricao,
                prefix=f"Isenção ({isen.status}) • {isen.inscricao.protocolo}",
            )

        if etype == "DocumentoCandidato" and (doc := doc_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_inscricao(
                etype=etype,
                elabel=elabel,
                eid=eid,
                insc=doc.inscricao,
                prefix=f"Doc. {doc.get_categoria_display()} • {doc.inscricao.protocolo}",
            )

        if etype == "Cobranca" and (cob := cobranca_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_inscricao(
                etype=etype,
                elabel=elabel,
                eid=eid,
                insc=cob.inscricao,
                prefix=f"Cobrança {cob.nosso_numero} ({cob.status})",
            )

        if etype == "RecursoAdministrativo" and (rec := recurso_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_inscricao(
                etype=etype,
                elabel=elabel,
                eid=eid,
                insc=rec.inscricao,
                prefix=f"Recurso {rec.protocolo} ({rec.status})",
            )

        if etype == "ItemConvocacao" and (ic := item_conv_map.get(parsed)) is not None:
            return AuditProfileCrossResolver._context_from_inscricao(
                etype=etype,
                elabel=elabel,
                eid=eid,
                insc=ic.inscricao,
                prefix=(
                    f"Vaga #{ic.numero_vaga_global} ({ic.lote.numero_edital_convocacao} — "
                    f"{ic.status})"
                ),
            )

        if etype == "LoteConvocacao" and (lc := lote_conv_map.get(parsed)) is not None:
            return ResolvedAuditTargetContext(
                entity_type=etype,
                entity_label=elabel,
                entity_id=eid,
                summary=(
                    f"Chamada {lc.numero_edital_convocacao} • Cargo {lc.cargo.codigo} "
                    f"({lc.quantidade_vagas} vagas)"
                ),
                linked_certame_codigo=lc.cargo.certame.codigo,
            )

        if etype == "Certame" and (cert := certame_map.get(parsed)) is not None:
            return ResolvedAuditTargetContext(
                entity_type=etype,
                entity_label=elabel,
                entity_id=eid,
                summary=f"{cert.codigo} — {cert.titulo}",
                linked_certame_codigo=cert.codigo,
            )

        if etype == "Cargo" and (cg := cargo_map.get(parsed)) is not None:
            return ResolvedAuditTargetContext(
                entity_type=etype,
                entity_label=elabel,
                entity_id=eid,
                summary=f"Cargo {cg.codigo} ({cg.nome}) • Edital {cg.certame.codigo}",
                linked_certame_codigo=cg.certame.codigo,
            )

        return ResolvedAuditTargetContext(
            entity_type=etype,
            entity_label=elabel,
            entity_id=eid,
            summary=f"{elabel} ({eid[:12]}…)",
        )

    @staticmethod
    def _context_from_candidato(
        *,
        etype: str,
        elabel: str,
        eid: str,
        cand: CandidatoProfile,
        summary_override: str = "",
        protocolo: str = "",
        certame_codigo: str = "",
    ) -> ResolvedAuditTargetContext:
        anonymized = cand.anonymized_at is not None
        nome = "[Titular Anonimizado LGPD]" if anonymized else cand.nome_exibicao
        _, _, _, verif_ext = format_datetime_brt(cand.verificado_em)
        has_foto = (not anonymized) and cand.possui_foto
        has_doc = (not anonymized) and cand.possui_documento_foto
        return ResolvedAuditTargetContext(
            entity_type=etype,
            entity_label=elabel,
            entity_id=eid,
            summary=summary_override or f"{nome} ({cand.cpf_mascarado})",
            linked_candidato_actor_id=f"cand:{cand.pk}",
            linked_candidato_id="" if anonymized else str(cand.pk),
            linked_candidato_nome=nome,
            linked_candidato_cpf_mascarado=cand.cpf_mascarado,
            linked_candidato_verificado=False if anonymized else cand.cadastro_verificado,
            linked_candidato_verificado_em_brt="" if anonymized else verif_ext,
            linked_candidato_possui_foto=has_foto,
            linked_candidato_foto_sha256=cand.foto_sha256 if has_foto else "",
            linked_candidato_possui_documento=has_doc,
            linked_candidato_doc_tipo_label=(
                translate_doc_identidade_label(cand.doc_identidade_tipo) if has_doc else ""
            ),
            linked_candidato_doc_sha256=cand.doc_identidade_sha256 if has_doc else "",
            linked_protocolo=protocolo,
            linked_certame_codigo=certame_codigo,
        )

    @staticmethod
    def _context_from_inscricao(
        *,
        etype: str,
        elabel: str,
        eid: str,
        insc: Inscricao,
        prefix: str,
    ) -> ResolvedAuditTargetContext:
        return AuditProfileCrossResolver._context_from_candidato(
            etype=etype,
            elabel=elabel,
            eid=eid,
            cand=insc.candidato,
            summary_override=prefix,
            protocolo=insc.protocolo,
            certame_codigo=insc.certame.codigo,
        )


class AuditLogQueryService:
    """Serviço de consulta paginada, busca cruzada por perfil e filtro temporal BRT."""

    ALLOWED_PAGE_SIZES = (10, 15, 25, 50, 100)

    def __init__(self, resolver: AuditProfileCrossResolver | None = None) -> None:
        self._resolver = resolver or AuditProfileCrossResolver()

    def query_paginated(
        self,
        *,
        page: int = 1,
        page_size: int = 15,
        q: str = "",
        perfil_tipo: str = "",
        actor_id: str = "",
        data_inicio: str = "",
        data_fim: str = "",
    ) -> PaginatedAuditResult:
        safe_page = max(1, int(page or 1))
        safe_size = min(100, max(5, int(page_size or 15)))

        total_geral = AuditLogEntry.objects.count()
        qs: QuerySet[AuditLogEntry] = AuditLogEntry.objects.all()

        actor_exact = (actor_id or "").strip()
        if actor_exact:
            qs = qs.filter(actor_id=actor_exact)

        tipo_norm = (perfil_tipo or "").strip().upper()
        if tipo_norm == PROFILE_KIND_CANDIDATO:
            qs = qs.filter(
                Q(actor_id__startswith="cand:")
                | Q(actor_id__startswith="candidato:")
                | Q(actor_role=SystemRole.CANDIDATO)
            )
        elif tipo_norm == PROFILE_KIND_STAFF:
            qs = qs.filter(
                Q(actor_id__startswith="staff:") | Q(actor_id__startswith="user:")
            ).exclude(actor_role=SystemRole.CANDIDATO)
        elif tipo_norm == PROFILE_KIND_SYSTEM:
            qs = qs.filter(
                Q(actor_id__startswith="system:")
                | Q(actor_id__startswith="worker:")
                | Q(actor_id__startswith="webhook:")
            )

        if data_inicio.strip():
            start_dt = self._parse_brt_date_bound(data_inicio.strip(), is_end=False)
            qs = qs.filter(occurred_at__gte=start_dt)

        if data_fim.strip():
            end_dt = self._parse_brt_date_bound(data_fim.strip(), is_end=True)
            qs = qs.filter(occurred_at__lte=end_dt)

        search_term = (q or "").strip()
        if search_term:
            qs = qs.filter(self._build_cross_profile_search_q(search_term))

        total_items = qs.count()
        total_pages = max(1, math.ceil(total_items / safe_size)) if total_items > 0 else 1
        if safe_page > total_pages:
            safe_page = total_pages

        offset = (safe_page - 1) * safe_size
        page_entries = list(qs.order_by("-id")[offset : offset + safe_size])

        enriched = self.enrich_entries(page_entries)

        atores_cand = (
            AuditLogEntry.objects.filter(
                Q(actor_id__startswith="cand:") | Q(actor_id__startswith="candidato:")
            )
            .values("actor_id")
            .distinct()
            .count()
        )
        atores_staff = (
            AuditLogEntry.objects.filter(
                Q(actor_id__startswith="staff:") | Q(actor_id__startswith="user:")
            )
            .exclude(actor_role=SystemRole.CANDIDATO)
            .values("actor_id")
            .distinct()
            .count()
        )

        perfil_individual = (
            self._resolver.resolve_single_actor(actor_exact) if actor_exact else None
        )

        return PaginatedAuditResult(
            items=enriched,
            page=safe_page,
            page_size=safe_size,
            total_items=total_items,
            total_pages=total_pages,
            has_previous=safe_page > 1,
            has_next=safe_page < total_pages,
            total_geral=total_geral,
            atores_candidatos_distintos=atores_cand,
            atores_operadores_distintos=atores_staff,
            perfil_individualizado=perfil_individual,
        )

    def enrich_entries(self, entries: list[AuditLogEntry]) -> list[EnrichedAuditRecord]:
        if not entries:
            return []

        actors_map = self._resolver.resolve_actors_in_bulk([e.actor_id for e in entries])
        targets_map = self._resolver.resolve_targets_in_bulk(entries)

        output: list[EnrichedAuditRecord] = []
        for e in entries:
            brt_iso, data_brt, hora_brt, extenso_brt = format_datetime_brt(e.occurred_at)
            output.append(
                EnrichedAuditRecord(
                    entry=e,
                    occurred_at_iso=e.occurred_at.isoformat(),
                    occurred_at_brt_iso=brt_iso,
                    data_brt=data_brt,
                    hora_brt=hora_brt,
                    data_hora_brt=extenso_brt,
                    actor_role_label=translate_role_label(e.actor_role),
                    action_label=translate_action_label(e.action),
                    actor_profile=actors_map[e.actor_id],
                    target_context=targets_map[e.id],
                )
            )
        return output

    @staticmethod
    def _parse_brt_date_bound(raw_ymd: str, *, is_end: bool) -> datetime:
        parsed_date = datetime.strptime(raw_ymd, "%Y-%m-%d").date()
        bound_time = time(23, 59, 59, 999999) if is_end else time(0, 0, 0, 0)
        return datetime.combine(parsed_date, bound_time, tzinfo=OFFICIAL_TZ)

    @staticmethod
    def _build_cross_profile_search_q(term: str) -> Q:
        """Cruza busca com CandidatoProfile, auth.User, Inscricao, Certame e AuditLogEntry."""
        query = (
            Q(actor_id__icontains=term)
            | Q(actor_role__icontains=term)
            | Q(action__icontains=term)
            | Q(entity_type__icontains=term)
            | Q(entity_id__icontains=term)
        )
        if term.isdigit():
            query |= Q(id=int(term))

        matched_actor_ids: set[str] = set()
        matched_entity_ids: set[str] = set()

        # 1. Busca em perfis de Candidato (nome, nome social, e-mail, CPF mascarado)
        cand_pks = list(
            CandidatoProfile.objects.filter(
                Q(nome_completo__icontains=term)
                | Q(nome_social__icontains=term)
                | Q(email__icontains=term)
                | Q(cpf_mascarado__icontains=term)
            ).values_list("pk", flat=True)[:200]
        )
        for cpk in cand_pks:
            cpk_str = str(cpk)
            matched_actor_ids.add(f"cand:{cpk_str}")
            matched_actor_ids.add(f"candidato:{cpk_str}")
            matched_entity_ids.add(cpk_str)

        # Inscrições ligadas aos candidatos encontrados ou protocolo pesquisado
        insc_qs = Inscricao.objects.filter(
            Q(protocolo__icontains=term)
            | (Q(candidato_id__in=cand_pks) if cand_pks else Q(pk__in=[]))
        )
        insc_pks = list(insc_qs.values_list("pk", flat=True)[:300])
        for ipk in insc_pks:
            matched_entity_ids.add(str(ipk))

        # Entidades derivadas da inscrição (isenção, documento, cobrança, recurso, convocação)
        if insc_pks:
            for child_model in (
                SolicitacaoIsencao,
                DocumentoCandidato,
                Cobranca,
                RecursoAdministrativo,
                ItemConvocacao,
            ):
                for child_pk in child_model.objects.filter(
                    inscricao_id__in=insc_pks
                ).values_list("pk", flat=True)[:300]:
                    matched_entity_ids.add(str(child_pk))

        # 2. Busca em Operadores Administrativos (username, nome, sobrenome, e-mail)
        staff_rows = list(
            User.objects.filter(
                Q(username__icontains=term)
                | Q(first_name__icontains=term)
                | Q(last_name__icontains=term)
                | Q(email__icontains=term)
            ).values_list("pk", "username")[:200]
        )
        for upk, uname in staff_rows:
            matched_actor_ids.add(f"staff:{uname}")
            matched_actor_ids.add(f"user:{uname}")
            matched_entity_ids.add(str(upk))

        # 3. Busca por código/título de Certame
        cert_pks = list(
            Certame.objects.filter(
                Q(codigo__icontains=term) | Q(titulo__icontains=term)
            ).values_list("pk", flat=True)[:100]
        )
        for cert_pk in cert_pks:
            matched_entity_ids.add(str(cert_pk))

        if matched_actor_ids:
            query |= Q(actor_id__in=matched_actor_ids)
        if matched_entity_ids:
            query |= Q(entity_id__in=matched_entity_ids)

        return query
