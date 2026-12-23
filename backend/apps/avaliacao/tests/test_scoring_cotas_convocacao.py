"""Testes críticos: Estatuto do Idoso, anulação, cotas concomitantes, snapshots e convocação."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.core.exceptions import PermissionDenied

from apps.accounts.models import SystemRole
from apps.avaliacao.engine import gerar_snapshot_classificacao
from apps.avaliacao.models import (
    AvaliacaoCegaItem,
    BlindEnvelopeMap,
    FolhaRespostaObjetiva,
    GabaritoOficial,
    ParecerComissaoEspecial,
    TipoComissaoEspecial,
    TipoSnapshotClassificacao,
    abrir_envelopes_cegos_cargo,
)
from apps.convocacao.models import (
    StatusConvocacaoItem,
    abrir_lote_convocacao,
    exportar_dossie_rh_privado,
    registrar_evento_convocado,
)
from apps.editais.models import (
    Cargo,
    Certame,
    EsferaAdministrativa,
    ModalidadeVaga,
    OrgaoContratante,
    ReservaVaga,
)
from apps.inscricoes.models import CandidatoProfile, Inscricao, InscricaoStatus

SP_TZ = ZoneInfo("America/Sao_Paulo")


def _gerar_cpf_valido(seed_nine: str) -> str:
    digs = [int(c) for c in seed_nine]
    for idx in (9, 10):
        total = sum(digs[num] * ((idx + 1) - num) for num in range(idx))
        digs.append(((total * 10) % 11) % 10)
    return "".join(str(d) for d in digs)


@pytest.mark.django_db
def test_full_scoring_blind_grading_quotas_tiebreak_and_convocation_cycle():
    orgao = OrgaoContratante.objects.create(
        nome="Ministério Público Estadual Modelo",
        sigla="MPE-MOD",
        cnpj="22333444000199",
        uf="SP",
        esfera=EsferaAdministrativa.ESTADUAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="MPE-2026-01",
        slug="mpe-2026-01",
        titulo="Concurso MPE 2026",
        numero_edital="01/2026",
        elaborado_por_id="user:gestor_01",
        edital_pdf_key="editais/mpe-2026-01/v1/edital.pdf",
        edital_pdf_sha256="b" * 64,
    )
    # 2 vagas AC, 1 vaga PPP, 1 vaga PcD
    cargo = Cargo.objects.create(
        certame=certame,
        codigo="PROM-ANL",
        nome="Analista Jurídico",
        escolaridade="Superior em Direito",
        remuneracao_inicial=Decimal("11200.00"),
        taxa_inscricao=Decimal("130.00"),
        vagas_imediatas=4,
    )
    ReservaVaga.objects.bulk_create(
        [
            ReservaVaga(
                cargo=cargo,
                modalidade=ModalidadeVaga.AMPLA_CONCORRENCIA,
                quantidade_vagas=2,
            ),
            ReservaVaga(cargo=cargo, modalidade=ModalidadeVaga.NEGROS_PPP, quantidade_vagas=1),
            ReservaVaga(cargo=cargo, modalidade=ModalidadeVaga.PCD, quantidade_vagas=1),
        ]
    )

    # Gabarito com Q3 ANULADA (vale 2.00 universal para presentes, mas não para ausentes)
    gabarito = GabaritoOficial.publicar_gabarito(
        cargo=cargo,
        itens={
            "1": {
                "alternativa": "A",
                "disciplina": "ESPECIFICA",
                "pontos": "4.0000",
                "anulada": False,
            },
            "2": {
                "alternativa": "B",
                "disciplina": "PORTUGUES",
                "pontos": "4.0000",
                "anulada": False,
            },
            "3": {
                "alternativa": "C",
                "disciplina": "GERAIS",
                "pontos": "2.0000",
                "anulada": True,
            },
        },
        elaborado_por_id="user:banca_elab",
        homologado_por_id="user:banca_homol",
    )

    # Candidatos:
    # 1) Cotista PPP em 1º geral (10 obj + 10 disc = 20.0000) -> ocupa AC #1 e NÃO consome PPP!
    # 2) Idoso 61 anos (6 obj + 4 disc = 10.0000, Específica=0, Português=4, Gerais=2 anulada)
    # 3) Jovem 30 anos (6 obj + 4 disc = 10.0000, Específica=4, Português=0, Gerais=2 anulada)
    #    -> Empata em 10.0000 com o Idoso; Jovem tem maior nota na Específica (4 vs 0),
    #       mas o Idoso VENCE pelo 1º critério legal (Estatuto da Pessoa Idosa >= 60 anos)!
    # 4) Cotista PPP #2 (6 obj + 2 disc = 8.0000) -> herda a vaga reservada PPP #1!
    # 5) Cotista PPP #3 (2 obj + 3 disc = 5.0000) -> suplente PPP (teste de desistência)
    # 6) Ausente (não recebe pontos da questão anulada e não entra na classificação)
    especificacoes = [
        (
            "Ana Cotista Top1",
            "100000001",
            date(1995, 3, 10),
            ModalidadeVaga.NEGROS_PPP,
            True,
            {"1": "A", "2": "B", "3": "D"},
            Decimal("10.0000"),
        ),
        (
            "Carlos Idoso 61",
            "100000002",
            date(1965, 1, 15),
            ModalidadeVaga.AMPLA_CONCORRENCIA,
            True,
            {"1": "E", "2": "B", "3": "D"},
            Decimal("4.0000"),
        ),
        (
            "Bruno Jovem 30",
            "100000003",
            date(1996, 6, 20),
            ModalidadeVaga.AMPLA_CONCORRENCIA,
            True,
            {"1": "A", "2": "E", "3": "D"},
            Decimal("4.0000"),
        ),
        (
            "Dandara Cotista PPP2",
            "100000004",
            date(1994, 4, 12),
            ModalidadeVaga.NEGROS_PPP,
            True,
            {"1": "A", "2": "E", "3": "E"},
            Decimal("2.0000"),
        ),
        (
            "Eduarda Cotista PPP3",
            "100000005",
            date(1993, 9, 5),
            ModalidadeVaga.NEGROS_PPP,
            True,
            {"1": "E", "2": "E", "3": "E"},
            Decimal("3.0000"),
        ),
        (
            "Fábio Ausente",
            "100000006",
            date(1991, 2, 2),
            ModalidadeVaga.AMPLA_CONCORRENCIA,
            False,
            {},
            Decimal("0.0000"),
        ),
    ]

    for idx, (nome, seed9, nasc, mod, presente, marcadas, nota_disc) in enumerate(
        especificacoes, start=1
    ):
        cand = CandidatoProfile.criar_com_cpf(
            nome_completo=nome,
            cpf=_gerar_cpf_valido(seed9),
            email=f"cand{idx}@example.org",
            data_nascimento=nasc,
        )
        insc = Inscricao.objects.create(
            protocolo=f"INSC-MPE-000{idx}",
            certame=certame,
            cargo=cargo,
            candidato=cand,
            modalidade_solicitada=mod,
            concorre_cotas_raciais=(mod == ModalidadeVaga.NEGROS_PPP),
            status=InscricaoStatus.CONFIRMADA,
        )
        if mod == ModalidadeVaga.NEGROS_PPP:
            ParecerComissaoEspecial.registrar_parecer(
                inscricao=insc,
                tipo_comissao=TipoComissaoEspecial.HETEROIDENTIFICACAO,
                deferido=True,
                parecer_fundamentado="Fenótipo confirmado por unanimidade pela comissão.",
                avaliado_por_id="user:comissao_cotas_01",
            )

        FolhaRespostaObjetiva.objects.create(
            inscricao=insc,
            presente=presente,
            respostas_marcadas=marcadas,
        )
        if presente:
            env = BlindEnvelopeMap.gerar_envelope(
                inscricao=insc,
                gerado_por_id="user:custodia_malote",
            )
            AvaliacaoCegaItem.objects.create(
                cargo=cargo,
                codigo_anonimo=env.codigo_anonimo,
                nota_discursiva=nota_disc,
                avaliador_id="user:avaliador_cego_01",
            )

    # Bloqueia geração de snapshot enquanto envelopes cegos ainda estão fechados
    with pytest.raises(PermissionDenied):
        gerar_snapshot_classificacao(
            cargo=cargo,
            gabarito=gabarito,
            tipo_snapshot=TipoSnapshotClassificacao.RESULTADO_PRELIMINAR,
            data_corte_idade=date(2026, 12, 31),
            actor_id="user:homologador_01",
        )

    # Abre envelopes com Segregação de Funções (coordenador != custodia_malote)
    abertos = abrir_envelopes_cegos_cargo(
        cargo=cargo,
        coordenador_id="user:coordenador_homologador",
    )
    assert abertos == 5

    snap_prelim = gerar_snapshot_classificacao(
        cargo=cargo,
        gabarito=gabarito,
        tipo_snapshot=TipoSnapshotClassificacao.RESULTADO_PRELIMINAR,
        data_corte_idade=date(2026, 12, 31),
        actor_id="user:coordenador_homologador",
    )
    snap_final = gerar_snapshot_classificacao(
        cargo=cargo,
        gabarito=gabarito,
        tipo_snapshot=TipoSnapshotClassificacao.HOMOLOGADO_DEFINITIVO,
        data_corte_idade=date(2026, 12, 31),
        actor_id="user:coordenador_homologador",
    )

    # Reprodutibilidade bit-a-bit: mesmas entradas geram exatamente o mesmo snapshot_sha256
    assert snap_prelim.snapshot_sha256 == snap_final.snapshot_sha256

    rows = list(snap_final.linhas.order_by("posicao_ac"))
    assert len(rows) == 5  # Candidato ausente excluído

    # 1º lugar: Ana Cotista Top1 -> ocupa vaga AC #1 e NÃO consome vaga da cota PPP!
    assert rows[0].candidato_nome == "ANA COTISTA TOP1"
    assert rows[0].nota_final == Decimal("20.0000")
    assert rows[0].ocupa_vaga_imediata_ac is True
    assert rows[0].consome_vaga_cota_ppp is False

    # 2º lugar vs 3º lugar: empate em 10.0000 -> Carlos Idoso (61 anos) vence Bruno Jovem (30 anos)!
    assert rows[1].candidato_nome == "CARLOS IDOSO 61"
    assert rows[1].nota_final == Decimal("10.0000")
    assert rows[2].candidato_nome == "BRUNO JOVEM 30"
    assert rows[2].nota_final == Decimal("10.0000")
    assert rows[2].tiebreak_trace == "ESTATUTO_IDOSO_60_MAIS"

    # Dandara Cotista PPP2 (4º geral, 2º na lista PPP) consome a vaga reservada PPP #1!
    assert rows[3].candidato_nome == "DANDARA COTISTA PPP2"
    assert rows[3].consome_vaga_cota_ppp is True

    # Convocação: bloqueia uso de snapshot preliminar; aceita apenas HOMOLOGADO_DEFINITIVO
    prazo = datetime(2027, 3, 15, 18, 0, 0, tzinfo=SP_TZ)
    with pytest.raises(PermissionDenied):
        abrir_lote_convocacao(
            cargo=cargo,
            snapshot=snap_prelim,
            numero_edital_convocacao="CONV-01/2027",
            quantidade_vagas=3,
            prazo_apresentacao_em=prazo,
            actor_id="user:rh_01",
        )

    # Vagas 1 (AC -> Ana), 2 (AC -> Carlos Idoso), 3 (PPP -> Dandara, sem convocar Ana 2x!)
    lote = abrir_lote_convocacao(
        cargo=cargo,
        snapshot=snap_final,
        numero_edital_convocacao="CONV-01/2027",
        quantidade_vagas=3,
        prazo_apresentacao_em=prazo,
        actor_id="user:rh_01",
    )
    chamados = list(lote.itens.select_related("inscricao__candidato"))
    assert [c.inscricao.candidato.nome_completo for c in chamados] == [
        "ANA COTISTA TOP1",
        "CARLOS IDOSO 61",
        "DANDARA COTISTA PPP2",
    ]
    assert chamados[2].origem_vaga_legal == ModalidadeVaga.NEGROS_PPP
    assert chamados[2].lista_efetiva_utilizada == ModalidadeVaga.NEGROS_PPP

    # Desistência na vaga reservada PPP #3 -> convoca próxima da MESMA lista PPP (Eduarda)!
    substituto = registrar_evento_convocado(
        item=chamados[2],
        novo_status=StatusConvocacaoItem.DESISTENTE,
        actor_id="user:rh_01",
        actor_role=SystemRole.RH_ORGAO,
        convocar_substituto=True,
        novo_prazo_substituto=prazo + timedelta(days=10),
    )
    assert substituto is not None
    assert substituto.inscricao.candidato.nome_completo == "EDUARDA COTISTA PPP3"
    assert substituto.lista_efetiva_utilizada == ModalidadeVaga.NEGROS_PPP

    # Exportação RH privada exige papel RH_ORGAO e gera SHA-256 auditado
    with pytest.raises(PermissionDenied):
        exportar_dossie_rh_privado(
            lote=lote,
            actor_id="user:gestor_01",
            actor_role=SystemRole.GESTOR_EDITAL,
            persist_to_storage=False,
        )

    pacote_rh = exportar_dossie_rh_privado(
        lote=lote,
        actor_id="user:rh_01",
        actor_role=SystemRole.RH_ORGAO,
        persist_to_storage=False,
    )
    assert len(str(pacote_rh["sha256"])) == 64
    assert pacote_rh["quantidade_registros"] == 4
