"""Endpoints públicos de snapshots de classificação (CPF sempre mascarado) e visão cega da banca."""

from decimal import Decimal
from uuid import UUID

from django.shortcuts import get_object_or_404
from ninja import Router, Schema

from apps.avaliacao.models import BlindEnvelopeMap, ClassificationSnapshot

router = Router(tags=["Avaliação & Classificação"])


class SnapshotRowPublicOut(Schema):
    posicao_ac: int
    posicao_pcd: int | None
    posicao_ppp: int | None
    candidato_nome: str
    cpf_mascarado: str
    nota_final: Decimal
    ocupa_vaga_imediata_ac: bool
    consome_vaga_cota_pcd: bool
    consome_vaga_cota_ppp: bool
    tiebreak_trace: str


class SnapshotPublicOut(Schema):
    snapshot_id: UUID
    cargo_codigo: str
    tipo: str
    edital_versao: int
    gabarito_versao: int
    snapshot_sha256: str
    linhas: list[SnapshotRowPublicOut]


class BlindGradingItemOut(Schema):
    codigo_anonimo: str
    cargo_codigo: str


@router.get("/snapshots/{snapshot_id}", response=SnapshotPublicOut, auth=None)
def obter_snapshot_publico(request, snapshot_id: UUID):
    snap = get_object_or_404(
        ClassificationSnapshot.objects.select_related("cargo", "gabarito"),
        pk=snapshot_id,
    )
    rows = snap.linhas.order_by("posicao_ac")
    return SnapshotPublicOut(
        snapshot_id=snap.pk,
        cargo_codigo=snap.cargo.codigo,
        tipo=snap.tipo,
        edital_versao=snap.edital_versao,
        gabarito_versao=snap.gabarito.versao,
        snapshot_sha256=snap.snapshot_sha256,
        linhas=[
            SnapshotRowPublicOut(
                posicao_ac=r.posicao_ac,
                posicao_pcd=r.posicao_pcd,
                posicao_ppp=r.posicao_ppp,
                candidato_nome=r.candidato_nome,
                cpf_mascarado=r.cpf_mascarado,
                nota_final=r.nota_final,
                ocupa_vaga_imediata_ac=r.ocupa_vaga_imediata_ac,
                consome_vaga_cota_pcd=r.consome_vaga_cota_pcd,
                consome_vaga_cota_ppp=r.consome_vaga_cota_ppp,
                tiebreak_trace=r.tiebreak_trace,
            )
            for r in rows
        ],
    )


@router.get("/correcao-cega/lote/{cargo_id}", response=list[BlindGradingItemOut])
def listar_provas_desidentificadas(request, cargo_id: UUID):
    """Retorna apenas `codigo_anonimo` sem qualquer JOIN com nome, CPF ou número de inscrição."""
    envelopes = BlindEnvelopeMap.objects.select_related("cargo").filter(
        cargo_id=cargo_id,
        aberto=False,
    )
    return [
        BlindGradingItemOut(codigo_anonimo=e.codigo_anonimo, cargo_codigo=e.cargo.codigo)
        for e in envelopes
    ]
