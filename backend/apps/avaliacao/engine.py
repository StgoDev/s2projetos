"""Motor determinístico de pontuação (`Decimal`), cotas concomitantes, desempate e snapshots."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from django.core.exceptions import PermissionDenied
from django.db import transaction

from apps.avaliacao.models import (
    AvaliacaoCegaItem,
    BlindEnvelopeMap,
    ClassificationSnapshot,
    ClassificationSnapshotRow,
    FolhaRespostaObjetiva,
    GabaritoOficial,
)
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import Cargo, ModalidadeVaga, ReservaVaga
from apps.inscricoes.models import Inscricao, InscricaoStatus

FOUR_DEC = Decimal("0.0001")


def q4(val: Decimal) -> Decimal:
    return val.quantize(FOUR_DEC, rounding=ROUND_HALF_UP)


def calcular_idade_completa_anos(nascimento: date, data_corte: date) -> int:
    anos = data_corte.year - nascimento.year
    if (data_corte.month, data_corte.day) < (nascimento.month, nascimento.day):
        anos -= 1
    return anos


@dataclass
class _CandidateScoreCard:
    inscricao: Inscricao
    idoso_60_mais: bool
    idade_dias: int
    nota_especifica: Decimal
    nota_portugues: Decimal
    nota_gerais: Decimal
    nota_objetiva: Decimal
    nota_discursiva: Decimal
    nota_titulos: Decimal
    nota_final: Decimal
    posicao_ac: int = 0
    posicao_pcd: int | None = None
    posicao_ppp: int | None = None
    ocupa_vaga_imediata_ac: bool = False
    consome_vaga_cota_pcd: bool = False
    consome_vaga_cota_ppp: bool = False
    tiebreak_trace: str = "NOTA_FINAL"

    def sort_key(self) -> tuple:
        return (
            self.nota_final,
            1 if self.idoso_60_mais else 0,
            self.nota_especifica,
            self.nota_portugues,
            self.nota_discursiva,
            self.nota_titulos,
            self.idade_dias,
            # Desempate técnico determinístico caso todos os critérios empatem
            self.inscricao.protocolo,
        )


def _identificar_criterio_desempate(prev: _CandidateScoreCard, curr: _CandidateScoreCard) -> str:
    if prev.nota_final != curr.nota_final:
        return "NOTA_FINAL"
    if prev.idoso_60_mais != curr.idoso_60_mais:
        return "ESTATUTO_IDOSO_60_MAIS"
    if prev.nota_especifica != curr.nota_especifica:
        return "CONHECIMENTOS_ESPECIFICOS"
    if prev.nota_portugues != curr.nota_portugues:
        return "LINGUA_PORTUGUESA"
    if prev.nota_discursiva != curr.nota_discursiva:
        return "PROVA_DISCURSIVA"
    if prev.nota_titulos != curr.nota_titulos:
        return "PROVA_TITULOS"
    if prev.idade_dias != curr.idade_dias:
        return "MAIOR_IDADE_EM_DIAS"
    return "EMPATE_TECNICO_SORTEIO_AUDITADO"


@transaction.atomic
def gerar_snapshot_classificacao(
    *,
    cargo: Cargo,
    gabarito: GabaritoOficial,
    tipo_snapshot: str,
    data_corte_idade: date,
    actor_id: str,
    actor_role: str = "HOMOLOGADOR",
) -> ClassificationSnapshot:
    """Calcula notas em Decimal, aplica cotas concomitantes e materializa snapshot imutável."""
    envelopes_fechados = BlindEnvelopeMap.objects.filter(cargo=cargo, aberto=False).exists()
    if envelopes_fechados:
        raise PermissionDenied(
            "Existem envelopes cegos fechados neste cargo; abra-os formalmente antes de consolidar."
        )

    reservas = {
        r.modalidade: r.quantidade_vagas
        for r in ReservaVaga.objects.filter(cargo=cargo, archived_at__isnull=True)
    }
    vagas_ac = reservas.get(ModalidadeVaga.AMPLA_CONCORRENCIA, cargo.vagas_imediatas)
    vagas_pcd = reservas.get(ModalidadeVaga.PCD, 0)
    vagas_ppp = reservas.get(ModalidadeVaga.NEGROS_PPP, 0)

    envelopes_abertos = {
        e.inscricao_id: e.codigo_anonimo
        for e in BlindEnvelopeMap.objects.filter(cargo=cargo, aberto=True)
    }
    notas_cegas = {
        item.codigo_anonimo: item
        for item in AvaliacaoCegaItem.objects.filter(
            cargo=cargo,
            codigo_anonimo__in=list(envelopes_abertos.values()),
        )
    }
    folhas_map = {
        f.inscricao_id: f
        for f in FolhaRespostaObjetiva.objects.filter(inscricao__cargo=cargo)
    }

    inscricoes = list(
        Inscricao.objects.select_related("candidato")
        .filter(cargo=cargo, status=InscricaoStatus.CONFIRMADA, archived_at__isnull=True)
        .order_by("protocolo")
    )

    cards: list[_CandidateScoreCard] = []
    for insc in inscricoes:
        folha = folhas_map.get(insc.pk)
        if folha is None or not folha.presente:
            continue

        esp = Decimal("0.0000")
        port = Decimal("0.0000")
        ger = Decimal("0.0000")

        for q_num, spec in sorted(gabarito.itens.items()):
            pontos = Decimal(str(spec.get("pontos", "1.0000")))
            anulada = bool(spec.get("anulada", False))
            alternativa_correta = str(spec.get("alternativa", "")).strip().upper()
            marcada = str(folha.respostas_marcadas.get(q_num, "")).strip().upper()
            disciplina = str(spec.get("disciplina", "GERAIS")).strip().upper()

            if anulada or (marcada and marcada == alternativa_correta):
                if disciplina == "ESPECIFICA":
                    esp += pontos
                elif disciplina == "PORTUGUES":
                    port += pontos
                else:
                    ger += pontos

        esp = q4(esp)
        port = q4(port)
        ger = q4(ger)
        objetiva = q4(esp + port + ger)

        disc = Decimal("0.0000")
        tit = Decimal("0.0000")
        cod_anon = envelopes_abertos.get(insc.pk)
        if cod_anon and cod_anon in notas_cegas:
            disc = q4(notas_cegas[cod_anon].nota_discursiva)
            tit = q4(notas_cegas[cod_anon].nota_titulos)

        final = q4(objetiva + disc + tit)
        nasc = insc.candidato.data_nascimento
        idoso = calcular_idade_completa_anos(nasc, data_corte_idade) >= 60
        idade_dias = max(0, (data_corte_idade - nasc).days)

        cards.append(
            _CandidateScoreCard(
                inscricao=insc,
                idoso_60_mais=idoso,
                idade_dias=idade_dias,
                nota_especifica=esp,
                nota_portugues=port,
                nota_gerais=ger,
                nota_objetiva=objetiva,
                nota_discursiva=disc,
                nota_titulos=tit,
                nota_final=final,
            )
        )

    cards.sort(key=lambda c: c.sort_key(), reverse=True)

    rank_pcd = 0
    consumidas_pcd = 0
    rank_ppp = 0
    consumidas_ppp = 0

    for idx, card in enumerate(cards, start=1):
        card.posicao_ac = idx
        card.ocupa_vaga_imediata_ac = idx <= vagas_ac
        if idx > 1:
            card.tiebreak_trace = _identificar_criterio_desempate(cards[idx - 2], card)

        # Concorrência concomitante: aprovado dentro das vagas AC NÃO consome vaga da lista de cota
        if card.inscricao.pcd_deferido:
            rank_pcd += 1
            card.posicao_pcd = rank_pcd
            if not card.ocupa_vaga_imediata_ac and consumidas_pcd < vagas_pcd:
                consumidas_pcd += 1
                card.consome_vaga_cota_pcd = True

        if card.inscricao.cota_racial_deferida:
            rank_ppp += 1
            card.posicao_ppp = rank_ppp
            if not card.ocupa_vaga_imediata_ac and consumidas_ppp < vagas_ppp:
                consumidas_ppp += 1
                card.consome_vaga_cota_ppp = True

    canonical_rows = [
        {
            "inscricao_id": str(c.inscricao.pk),
            "protocolo": c.inscricao.protocolo,
            "posicao_ac": c.posicao_ac,
            "posicao_pcd": c.posicao_pcd,
            "posicao_ppp": c.posicao_ppp,
            "nota_final": str(c.nota_final),
            "nota_especifica": str(c.nota_especifica),
            "nota_portugues": str(c.nota_portugues),
            "nota_discursiva": str(c.nota_discursiva),
            "nota_titulos": str(c.nota_titulos),
            "idoso_60_mais": c.idoso_60_mais,
            "ocupa_vaga_imediata_ac": c.ocupa_vaga_imediata_ac,
            "consome_vaga_cota_pcd": c.consome_vaga_cota_pcd,
            "consome_vaga_cota_ppp": c.consome_vaga_cota_ppp,
            "tiebreak_trace": c.tiebreak_trace,
        }
        for c in cards
    ]
    canonical_payload = json.dumps(
        {
            "cargo_id": str(cargo.pk),
            "edital_versao": cargo.certame.versao_vigente,
            "gabarito_versao": gabarito.versao,
            "data_corte_idade": data_corte_idade.isoformat(),
            "rows": canonical_rows,
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    snapshot_sha = hashlib.sha256(canonical_payload).hexdigest()

    snapshot = ClassificationSnapshot.objects.create(
        cargo=cargo,
        gabarito=gabarito,
        edital_versao=cargo.certame.versao_vigente,
        tipo=tipo_snapshot,
        data_corte_idade=data_corte_idade,
        parametros_aplicados={
            "vagas_ac": vagas_ac,
            "vagas_pcd": vagas_pcd,
            "vagas_ppp": vagas_ppp,
            "regras_desempate": cargo.certame.regras_desempate,
        },
        snapshot_sha256=snapshot_sha,
        gerado_por_id=actor_id,
    )

    ClassificationSnapshotRow.objects.bulk_create(
        [
            ClassificationSnapshotRow(
                snapshot=snapshot,
                inscricao=c.inscricao,
                cpf_mascarado=c.inscricao.candidato.cpf_mascarado,
                candidato_nome=c.inscricao.candidato.nome_exibicao,
                idoso_prioridade_legal=c.idoso_60_mais,
                idade_dias=c.idade_dias,
                nota_especifica=c.nota_especifica,
                nota_portugues=c.nota_portugues,
                nota_gerais=c.nota_gerais,
                nota_objetiva=c.nota_objetiva,
                nota_discursiva=c.nota_discursiva,
                nota_titulos=c.nota_titulos,
                nota_final=c.nota_final,
                posicao_ac=c.posicao_ac,
                posicao_pcd=c.posicao_pcd,
                posicao_ppp=c.posicao_ppp,
                ocupa_vaga_imediata_ac=c.ocupa_vaga_imediata_ac,
                consome_vaga_cota_pcd=c.consome_vaga_cota_pcd,
                consome_vaga_cota_ppp=c.consome_vaga_cota_ppp,
                tiebreak_trace=c.tiebreak_trace,
            )
            for c in cards
        ]
    )

    AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action="CLASSIFICATION_SNAPSHOT_GENERATED",
        entity_type="ClassificationSnapshot",
        entity_id=str(snapshot.pk),
        after_hash=snapshot_sha,
        diff_payload={
            "cargo_codigo": cargo.codigo,
            "tipo": tipo_snapshot,
            "total_classificados": len(cards),
            "snapshot_sha256": snapshot_sha,
        },
    )
    return snapshot
