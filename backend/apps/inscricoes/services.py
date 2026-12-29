"""Serviços OOP de alta demanda para Gestão de Inscrições e Triagem de Isenções.

Implementa paginação determinística, cálculo exato de número de ordem cronológico (`numero_ordem`),
formatação oficial `America/Sao_Paulo` (BRT), consulta dedicada de comprovantes pendentes e
julgamento em lote auditado de solicitações de isenção (Regras 01, 02 e 05).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, time
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Exists, IntegerField, OuterRef, Q, QuerySet, Subquery, Value
from django.db.models.functions import Coalesce

from apps.avaliacao.models import ClassificationSnapshotRow
from apps.convocacao.models import ItemConvocacao
from apps.core_audit.models import AuditLogEntry
from apps.core_audit.services import format_datetime_brt
from apps.editais.models import Certame
from apps.financeiro.models import Cobranca, StatusCobranca
from apps.inscricoes.models import (
    CategoriaDocumento,
    DocumentoCandidato,
    Inscricao,
    InscricaoStatus,
    SolicitacaoIsencao,
    StatusAnalise,
)

OFFICIAL_TZ = ZoneInfo("America/Sao_Paulo")


def parse_brt_date_bound(raw_ymd: str, *, is_end: bool) -> datetime:
    parsed = datetime.strptime(raw_ymd, "%Y-%m-%d").date()
    bound = time(23, 59, 59, 999999) if is_end else time(0, 0, 0, 0)
    return datetime.combine(parsed, bound, tzinfo=OFFICIAL_TZ)


@dataclass(frozen=True)
class InscricaoListItemDTO:
    id: str
    numero_ordem: int
    protocolo: str
    created_at_iso: str
    data_brt: str
    hora_brt: str
    data_hora_brt: str
    certame_codigo: str
    certame_titulo: str
    cargo_codigo: str
    cargo_nome: str
    candidato_nome: str
    cpf_mascarado: str
    candidato_email: str
    modalidade: str
    status: str
    comprovante_pendente: bool
    possui_pagamento_confirmado: bool
    permite_excluir: bool
    motivo_bloqueio_exclusao: str
    cci_emitido: bool


@dataclass(frozen=True)
class InscricaoSummaryDTO:
    total_ativas: int
    total_filtrado: int
    confirmadas: int
    aguardando_pagamento: int
    isencao_em_analise: int


@dataclass(frozen=True)
class PaginatedInscricoesDTO:
    items: list[InscricaoListItemDTO]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_previous: bool
    has_next: bool
    resumo: InscricaoSummaryDTO
    certames_disponiveis: list[tuple[str, str]]


@dataclass(frozen=True)
class IsencaoTriageItemDTO:
    id: str
    numero_ordem: int
    inscricao_id: str
    protocolo: str
    certame_codigo: str
    cargo_codigo: str
    candidato_nome: str
    cpf_mascarado: str
    hipotese_legal: str
    status: str
    solicitado_data_brt: str
    solicitado_hora_brt: str
    solicitado_data_hora_brt: str
    comprovante_doc_id: str
    comprovante_formato: str
    parecer: str
    analisado_por_id: str
    analisado_em_brt: str


@dataclass(frozen=True)
class IsencaoCountersDTO:
    pendentes: int
    deferidas: int
    indeferidas: int
    todas: int


@dataclass(frozen=True)
class PaginatedIsencoesDTO:
    items: list[IsencaoTriageItemDTO]
    page: int
    page_size: int
    total_items: int
    total_pages: int
    has_previous: bool
    has_next: bool
    status_filtro_aplicado: str
    contadores: IsencaoCountersDTO


class InscricaoQueryService:
    """Consulta paginada de inscrições com número de ordem cronológico e data/hora BRT."""

    def query_paginated(
        self,
        *,
        page: int = 1,
        page_size: int = 25,
        q: str = "",
        certame_codigo: str = "",
        status: str = "",
        modalidade: str = "",
        data_inicio: str = "",
        data_fim: str = "",
        ordenacao: str = "recentes",
    ) -> PaginatedInscricoesDTO:
        safe_page = max(1, int(page or 1))
        safe_size = min(100, max(1, int(page_size or 25)))

        active_base = Inscricao.objects.filter(archived_at__isnull=True)
        cert_filter = (certame_codigo or "").strip()
        scope_base = (
            active_base.filter(certame__codigo=cert_filter) if cert_filter else active_base
        )

        # KPIs rápidos sobre o escopo (geral ou certame selecionado)
        agg = scope_base.aggregate(
            total_ativas=Count("id"),
            confirmadas=Count("id", filter=Q(status=InscricaoStatus.CONFIRMADA)),
            aguardando_pagamento=Count(
                "id", filter=Q(status=InscricaoStatus.AGUARDANDO_PAGAMENTO)
            ),
            isencao_em_analise=Count(
                "id", filter=Q(status=InscricaoStatus.ISENCAO_EM_ANALISE)
            ),
        )

        has_comp_doc_subq = DocumentoCandidato.objects.filter(
            inscricao_id=OuterRef("pk"),
            categoria=CategoriaDocumento.COMPROVANTE_PAGAMENTO,
            archived_at__isnull=True,
        )
        has_paid_cob_subq = Cobranca.objects.filter(
            inscricao_id=OuterRef("pk"),
            status=StatusCobranca.PAGA,
            archived_at__isnull=True,
        )
        has_snap_subq = ClassificationSnapshotRow.objects.filter(
            inscricao_id=OuterRef("pk"),
            archived_at__isnull=True,
        )
        has_conv_subq = ItemConvocacao.objects.filter(
            inscricao_id=OuterRef("pk"),
            archived_at__isnull=True,
        )

        qs: QuerySet[Inscricao] = scope_base.select_related(
            "certame", "cargo", "candidato"
        ).annotate(
            _has_comp_doc=Exists(has_comp_doc_subq),
            _has_paid_cob=Exists(has_paid_cob_subq),
            _has_snap=Exists(has_snap_subq),
            _has_conv=Exists(has_conv_subq),
        )

        status_norm = (status or "").strip().upper()
        if status_norm == "COMPROVANTE_PENDENTE":
            qs = qs.filter(
                status=InscricaoStatus.AGUARDANDO_PAGAMENTO,
                _has_comp_doc=True,
            )
        elif status_norm:
            qs = qs.filter(status=status_norm)

        mod_norm = (modalidade or "").strip().upper()
        if mod_norm:
            qs = qs.filter(modalidade_solicitada=mod_norm)

        if data_inicio.strip():
            qs = qs.filter(
                created_at__gte=parse_brt_date_bound(data_inicio.strip(), is_end=False)
            )
        if data_fim.strip():
            qs = qs.filter(
                created_at__lte=parse_brt_date_bound(data_fim.strip(), is_end=True)
            )

        term = (q or "").strip()
        if term:
            qs = qs.filter(
                Q(protocolo__icontains=term)
                | Q(candidato__nome_completo__icontains=term)
                | Q(candidato__nome_social__icontains=term)
                | Q(candidato__cpf_mascarado__icontains=term)
                | Q(candidato__email__icontains=term)
                | Q(cargo__codigo__icontains=term)
                | Q(cargo__nome__icontains=term)
                | Q(certame__codigo__icontains=term)
            )

        total_items = qs.count()
        total_pages = max(1, math.ceil(total_items / safe_size)) if total_items > 0 else 1
        if safe_page > total_pages:
            safe_page = total_pages

        order_fields = (
            ("created_at", "pk")
            if (ordenacao or "").strip().lower() == "ordem_asc"
            else ("-created_at", "-pk")
        )

        # Subconsulta correlacionada avaliada apenas nos registros da página atual (<= 100 itens)
        order_num_subq = (
            scope_base.filter(
                Q(created_at__lt=OuterRef("created_at"))
                | (Q(created_at=OuterRef("created_at")) & Q(pk__lte=OuterRef("pk")))
            )
            .order_by()
            .annotate(_g=Value(1))
            .values("_g")
            .annotate(_cnt=Count("pk"))
            .values("_cnt")
        )

        offset = (safe_page - 1) * safe_size
        page_rows = list(
            qs.annotate(
                _numero_ordem=Coalesce(
                    Subquery(order_num_subq, output_field=IntegerField()),
                    Value(1),
                )
            ).order_by(*order_fields)[offset : offset + safe_size]
        )

        items_out: list[InscricaoListItemDTO] = []
        for row in page_rows:
            _, data_brt, hora_brt, dh_brt = format_datetime_brt(row.created_at)
            tem_comp_pendente = bool(
                row.status == InscricaoStatus.AGUARDANDO_PAGAMENTO and row._has_comp_doc
            )
            paid = bool(row._has_paid_cob)
            homol_or_conv = bool(row._has_snap or row._has_conv)
            motivo_bloq = ""
            if paid:
                motivo_bloq = "Possui pagamento liquidado/conciliado"
            elif homol_or_conv:
                motivo_bloq = "Integra classificação homologada ou convocação"

            items_out.append(
                InscricaoListItemDTO(
                    id=str(row.pk),
                    numero_ordem=int(row._numero_ordem),
                    protocolo=row.protocolo,
                    created_at_iso=row.created_at.isoformat(),
                    data_brt=data_brt,
                    hora_brt=hora_brt,
                    data_hora_brt=dh_brt,
                    certame_codigo=row.certame.codigo,
                    certame_titulo=row.certame.titulo,
                    cargo_codigo=row.cargo.codigo,
                    cargo_nome=row.cargo.nome,
                    candidato_nome=row.candidato.nome_exibicao,
                    cpf_mascarado=row.candidato.cpf_mascarado,
                    candidato_email=row.candidato.email,
                    modalidade=row.modalidade_solicitada,
                    status=row.status,
                    comprovante_pendente=tem_comp_pendente,
                    possui_pagamento_confirmado=paid,
                    permite_excluir=not (paid or homol_or_conv),
                    motivo_bloqueio_exclusao=motivo_bloq,
                    cci_emitido=bool(row.cci_sha256),
                )
            )

        certames_opts = list(
            Certame.objects.filter(archived_at__isnull=True)
            .order_by("-created_at")
            .values_list("codigo", "titulo")
        )

        return PaginatedInscricoesDTO(
            items=items_out,
            page=safe_page,
            page_size=safe_size,
            total_items=total_items,
            total_pages=total_pages,
            has_previous=safe_page > 1,
            has_next=safe_page < total_pages,
            resumo=InscricaoSummaryDTO(
                total_ativas=int(agg["total_ativas"] or 0),
                total_filtrado=total_items,
                confirmadas=int(agg["confirmadas"] or 0),
                aguardando_pagamento=int(agg["aguardando_pagamento"] or 0),
                isencao_em_analise=int(agg["isencao_em_analise"] or 0),
            ),
            certames_disponiveis=certames_opts,
        )

    @staticmethod
    def list_pending_payment_receipts() -> list[dict]:
        """Lista todos os comprovantes pendentes sem truncar nas últimas 100 inscrições."""
        pending_inscs = (
            Inscricao.objects.select_related("certame", "cargo", "candidato")
            .prefetch_related("cobrancas", "documentos")
            .filter(
                archived_at__isnull=True,
                status=InscricaoStatus.AGUARDANDO_PAGAMENTO,
                documentos__categoria=CategoriaDocumento.COMPROVANTE_PAGAMENTO,
                documentos__archived_at__isnull=True,
            )
            .distinct()
            .order_by("created_at")
        )

        out: list[dict] = []
        for i in pending_inscs:
            comp_doc = next(
                (
                    d
                    for d in sorted(
                        i.documentos.all(),
                        key=lambda item: item.created_at,
                        reverse=True,
                    )
                    if d.archived_at is None
                    and d.categoria == CategoriaDocumento.COMPROVANTE_PAGAMENTO
                ),
                None,
            )
            if comp_doc is None:
                continue
            cob = next(
                (
                    c
                    for c in sorted(
                        i.cobrancas.all(),
                        key=lambda item: item.created_at,
                        reverse=True,
                    )
                    if c.archived_at is None
                ),
                None,
            )
            out.append(
                {
                    "inscricao_id": str(i.pk),
                    "documento_id": str(comp_doc.pk),
                    "protocolo": i.protocolo,
                    "certame_codigo": i.certame.codigo,
                    "cargo_codigo": i.cargo.codigo,
                    "candidato_nome": i.candidato.nome_exibicao,
                    "cpf_mascarado": i.candidato.cpf_mascarado,
                    "nosso_numero": cob.nosso_numero if cob else "—",
                    "metodo_pagamento": cob.metodo if cob else "BOLETO",
                    "valor_nominal": str(
                        cob.valor_nominal if cob else i.cargo.taxa_inscricao
                    ),
                    "content_type": comp_doc.content_type,
                    "tamanho_bytes": comp_doc.tamanho_bytes,
                    "arquivo_sha256": comp_doc.arquivo_sha256,
                    "enviado_em": comp_doc.created_at.isoformat(),
                }
            )
        return out


class IsencaoTriageService:
    """Estação paginada de alta produtividade para Triagem de Solicitações de Isenção."""

    def query_paginated(
        self,
        *,
        page: int = 1,
        page_size: int = 25,
        status: str | None = None,
        q: str = "",
        certame_codigo: str = "",
        ordenacao: str = "fila_fifo",
    ) -> PaginatedIsencoesDTO:
        safe_page = max(1, int(page or 1))
        safe_size = min(100, max(1, int(page_size or 25)))

        active_base = SolicitacaoIsencao.objects.filter(
            archived_at__isnull=True,
            inscricao__archived_at__isnull=True,
        )
        cert_filter = (certame_codigo or "").strip()
        scope_base = (
            active_base.filter(inscricao__certame__codigo=cert_filter)
            if cert_filter
            else active_base
        )

        counts = scope_base.aggregate(
            todas=Count("id"),
            pendentes=Count("id", filter=Q(status=StatusAnalise.PENDENTE)),
            deferidas=Count("id", filter=Q(status=StatusAnalise.DEFERIDO)),
            indeferidas=Count("id", filter=Q(status=StatusAnalise.INDEFERIDO)),
        )
        contadores = IsencaoCountersDTO(
            pendentes=int(counts["pendentes"] or 0),
            deferidas=int(counts["deferidas"] or 0),
            indeferidas=int(counts["indeferidas"] or 0),
            todas=int(counts["todas"] or 0),
        )

        # Quando status não é enviado explicitamente (carga inicial SSR), foca nas PENDENTES
        # se houver fila pendente; caso contrário exibe TODAS para histórico imediato.
        if status is None:
            effective_status = StatusAnalise.PENDENTE if contadores.pendentes > 0 else "TODAS"
        else:
            raw_st = status.strip().upper()
            effective_status = raw_st if raw_st else "TODAS"

        qs: QuerySet[SolicitacaoIsencao] = scope_base.select_related(
            "inscricao",
            "inscricao__certame",
            "inscricao__cargo",
            "inscricao__candidato",
        )

        if effective_status in {
            StatusAnalise.PENDENTE,
            StatusAnalise.DEFERIDO,
            StatusAnalise.INDEFERIDO,
        }:
            qs = qs.filter(status=effective_status)

        term = (q or "").strip()
        if term:
            qs = qs.filter(
                Q(inscricao__protocolo__icontains=term)
                | Q(inscricao__candidato__nome_completo__icontains=term)
                | Q(inscricao__candidato__nome_social__icontains=term)
                | Q(inscricao__candidato__cpf_mascarado__icontains=term)
                | Q(hipotese_legal__icontains=term)
                | Q(inscricao__cargo__codigo__icontains=term)
                | Q(inscricao__certame__codigo__icontains=term)
            )

        total_items = qs.count()
        total_pages = max(1, math.ceil(total_items / safe_size)) if total_items > 0 else 1
        if safe_page > total_pages:
            safe_page = total_pages

        order_fields = (
            ("-created_at", "-pk")
            if (ordenacao or "").strip().lower() == "recentes"
            else ("created_at", "pk")
        )

        order_num_subq = (
            scope_base.filter(
                Q(created_at__lt=OuterRef("created_at"))
                | (Q(created_at=OuterRef("created_at")) & Q(pk__lte=OuterRef("pk")))
            )
            .order_by()
            .annotate(_g=Value(1))
            .values("_g")
            .annotate(_cnt=Count("pk"))
            .values("_cnt")
        )

        offset = (safe_page - 1) * safe_size
        page_rows = list(
            qs.annotate(
                _numero_ordem=Coalesce(
                    Subquery(order_num_subq, output_field=IntegerField()),
                    Value(1),
                )
            ).order_by(*order_fields)[offset : offset + safe_size]
        )

        # Busca em lote os anexos ISENCAO_CADUNICO das inscrições da página (zero N+1)
        insc_ids = [r.inscricao_id for r in page_rows]
        doc_by_insc: dict = {}
        if insc_ids:
            for d in (
                DocumentoCandidato.objects.filter(
                    inscricao_id__in=insc_ids,
                    categoria=CategoriaDocumento.ISENCAO_CADUNICO,
                    archived_at__isnull=True,
                )
                .order_by("created_at")
            ):
                doc_by_insc[d.inscricao_id] = d

        items_out: list[IsencaoTriageItemDTO] = []
        for row in page_rows:
            _, s_data, s_hora, s_dh = format_datetime_brt(row.created_at)
            _, _, _, analisado_dh = format_datetime_brt(row.analisado_em)
            doc = doc_by_insc.get(row.inscricao_id)
            doc_id = str(doc.pk) if doc is not None else ""
            doc_fmt = ""
            if doc is not None:
                doc_fmt = (
                    "PDF"
                    if doc.content_type == "application/pdf"
                    else ("PNG" if doc.content_type == "image/png" else "JPEG")
                )

            items_out.append(
                IsencaoTriageItemDTO(
                    id=str(row.pk),
                    numero_ordem=int(row._numero_ordem),
                    inscricao_id=str(row.inscricao_id),
                    protocolo=row.inscricao.protocolo,
                    certame_codigo=row.inscricao.certame.codigo,
                    cargo_codigo=row.inscricao.cargo.codigo,
                    candidato_nome=row.inscricao.candidato.nome_exibicao,
                    cpf_mascarado=row.inscricao.candidato.cpf_mascarado,
                    hipotese_legal=row.hipotese_legal,
                    status=row.status,
                    solicitado_data_brt=s_data,
                    solicitado_hora_brt=s_hora,
                    solicitado_data_hora_brt=s_dh,
                    comprovante_doc_id=doc_id,
                    comprovante_formato=doc_fmt,
                    parecer=row.parecer,
                    analisado_por_id=row.analisado_por_id,
                    analisado_em_brt=analisado_dh,
                )
            )

        return PaginatedIsencoesDTO(
            items=items_out,
            page=safe_page,
            page_size=safe_size,
            total_items=total_items,
            total_pages=total_pages,
            has_previous=safe_page > 1,
            has_next=safe_page < total_pages,
            status_filtro_aplicado=effective_status,
            contadores=contadores,
        )

    @staticmethod
    @transaction.atomic
    def decidir_em_lote(
        *,
        isencao_ids: list[str],
        deferido: bool,
        parecer: str,
        actor_id: str,
        actor_role: str,
    ) -> dict:
        """Julga atomicamente um lote de isenções pendentes com trilha de auditoria."""
        parecer_limpo = (parecer or "").strip()
        if len(parecer_limpo) < 8:
            raise ValidationError(
                "Informe fundamentação mínima de 8 caracteres para a decisão em lote."
            )
        unique_ids = [i.strip() for i in dict.fromkeys(isencao_ids or []) if i and i.strip()]
        if not unique_ids:
            raise ValidationError("Selecione ao menos uma solicitação de isenção pendente.")
        if len(unique_ids) > 200:
            raise ValidationError("O julgamento em lote permite no máximo 200 itens por operação.")

        pendentes = list(
            SolicitacaoIsencao.objects.select_for_update()
            .select_related("inscricao")
            .filter(
                pk__in=unique_ids,
                status=StatusAnalise.PENDENTE,
                archived_at__isnull=True,
                inscricao__archived_at__isnull=True,
            )
        )
        if not pendentes:
            raise ValidationError(
                "Nenhuma das solicitações selecionadas encontra-se pendente de análise."
            )

        protocolos_decididos: list[str] = []
        for iso in pendentes:
            iso.decidir(
                deferido=deferido,
                parecer=parecer_limpo,
                actor_id=actor_id,
                actor_role=actor_role,
            )
            protocolos_decididos.append(iso.inscricao.protocolo)

        novo_status = StatusAnalise.DEFERIDO if deferido else StatusAnalise.INDEFERIDO
        AuditLogEntry.objects.create(
            actor_id=actor_id,
            actor_role=actor_role,
            action="ISENCAO_BATCH_DECIDED",
            entity_type="SolicitacaoIsencao",
            entity_id=f"batch:{len(pendentes)}",
            diff_payload={
                "status_aplicado": novo_status,
                "quantidade_processada": len(pendentes),
                "protocolos": protocolos_decididos[:50],
                "parecer": parecer_limpo,
            },
        )

        return {
            "processadas": len(pendentes),
            "status": novo_status,
            "protocolos": protocolos_decididos,
        }
