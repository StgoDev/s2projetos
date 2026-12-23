"""Endpoints públicos de transparência das listas de convocação (CPF mascarado)."""

from uuid import UUID

from django.shortcuts import get_object_or_404
from ninja import Router, Schema

from apps.convocacao.models import LoteConvocacao

router = Router(tags=["Convocação"])


class ItemConvocacaoPublicOut(Schema):
    numero_vaga_global: int
    origem_vaga_legal: str
    lista_efetiva_utilizada: str
    candidato_nome: str
    cpf_mascarado: str
    status: str


class LoteConvocacaoPublicOut(Schema):
    lote_id: UUID
    numero_edital_convocacao: str
    cargo_codigo: str
    itens: list[ItemConvocacaoPublicOut]


@router.get("/lotes/{lote_id}", response=LoteConvocacaoPublicOut, auth=None)
def consultar_lote_convocacao(request, lote_id: UUID):
    lote = get_object_or_404(LoteConvocacao.objects.select_related("cargo"), pk=lote_id)
    itens = lote.itens.select_related("inscricao__candidato").order_by(
        "numero_vaga_global",
        "created_at",
    )
    return LoteConvocacaoPublicOut(
        lote_id=lote.pk,
        numero_edital_convocacao=lote.numero_edital_convocacao,
        cargo_codigo=lote.cargo.codigo,
        itens=[
            ItemConvocacaoPublicOut(
                numero_vaga_global=i.numero_vaga_global,
                origem_vaga_legal=i.origem_vaga_legal,
                lista_efetiva_utilizada=i.lista_efetiva_utilizada,
                candidato_nome=i.inscricao.candidato.nome_exibicao,
                cpf_mascarado=i.inscricao.candidato.cpf_mascarado,
                status=i.status,
            )
            for i in itens
        ],
    )
