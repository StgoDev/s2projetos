"""Testes de integridade da Edição de Editais e Histórico Antes/Depois (SoD, inscritos e HMAC)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.test import Client

from apps.accounts.models import RoleAssignment, SystemRole
from apps.editais.models import (
    CertameEdicaoHistorico,
    EsferaAdministrativa,
    EtapaCronograma,
    OrgaoContratante,
)

SP_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()


def _gerar_cpf_valido(nove_digitos: str) -> str:
    digs = [int(c) for c in nove_digitos]
    for idx in (9, 10):
        soma = sum(digs[i] * ((idx + 1) - i) for i in range(idx))
        digs.append(((soma * 10) % 11) % 10)
    return "".join(str(d) for d in digs)


def _criar_operador(username: str, *roles: str) -> str:
    client = Client()
    u = User.objects.create_user(username, f"{username}@s2.local", "S2Pass@2026")
    for r in roles:
        RoleAssignment.objects.create(user=u, role=r, assigned_by_id="test", active=True)
    resp = client.post(
        "/api/v1/gestao/auth/login",
        data=json.dumps({"identificador": username, "senha": "S2Pass@2026"}),
        content_type="application/json",
    )
    assert resp.status_code == 200
    return resp.json()["token"]


@pytest.mark.django_db
def test_edicao_certame_sod_ultimo_editor_protecao_inscritos_e_historico_imutavel():
    client = Client()
    token_g1 = _criar_operador("gestor.criador", SystemRole.GESTOR_EDITAL)
    token_g2_duplo = _criar_operador(
        "gestor.editor2",
        SystemRole.GESTOR_EDITAL,
        SystemRole.HOMOLOGADOR,
    )
    token_h3 = _criar_operador(
        "homologador.isento",
        SystemRole.HOMOLOGADOR,
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )

    orgao = OrgaoContratante.objects.create(
        nome="Prefeitura Municipal de Parnaíba Exemplo",
        sigla="PMPE-PI",
        cnpj="11222333000181",
        uf="PI",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )

    now = datetime.now(tz=SP_TZ).replace(microsecond=0)
    ini_original = now - timedelta(hours=2)
    fim_original = now + timedelta(days=10)

    # 1. Criação inicial grava Revisão #1 (CRIACAO_RASCUNHO)
    resp_create = client.post(
        "/api/v1/gestao/editais/certames",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "codigo": "PMPE-010-2026",
                "titulo": "Seletivo Simplificado Inicial",
                "numero_edital": "010/2026",
                "modalidade_certame": "PROCESSO_SELETIVO_SIMPLIFICADO",
                "validade_meses": 12,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": True,
                "edital_pdf_sha256": "a" * 64,
                "cargos": [
                    {
                        "codigo": "PROF-01",
                        "nome": "Professor Anos Iniciais",
                        "escolaridade": "Licenciatura em Pedagogia",
                        "carga_horaria": "20h",
                        "remuneracao_inicial": "2433.89",
                        "taxa_inscricao": "100.00",
                        "vagas_ac": 10,
                        "vagas_pcd": 1,
                        "vagas_ppp": 0,
                        "cadastro_reserva": 20,
                        "possui_cadastro_reserva": True,
                    },
                    {
                        "codigo": "PROF-TEMP",
                        "nome": "Cargo Temporário Sem Inscritos",
                        "escolaridade": "Licenciatura",
                        "carga_horaria": "20h",
                        "remuneracao_inicial": "2433.89",
                        "taxa_inscricao": "100.00",
                        "vagas_ac": 2,
                        "vagas_pcd": 0,
                        "vagas_ppp": 0,
                        "cadastro_reserva": 5,
                        "possui_cadastro_reserva": True,
                    },
                ],
                "etapas_cronograma": [
                    {
                        "codigo_etapa": "INSCRICAO",
                        "titulo": "Período de Inscrições",
                        "inicio_em": ini_original.isoformat(),
                        "fim_em": fim_original.isoformat(),
                    }
                ],
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g1}",
    )
    assert resp_create.status_code == 201
    created_data = resp_create.json()
    slug = created_data["slug"]
    assert created_data["total_revisoes"] == 1

    # 2. Segundo operador edita o rascunho (arquiva PROF-TEMP sem hard delete e altera vagas)
    resp_edit_draft = client.put(
        "/api/v1/gestao/editais/certames/PMPE-010-2026",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "titulo": "Seletivo Simplificado Revisado",
                "numero_edital": "010/2026",
                "modalidade_certame": "PROCESSO_SELETIVO_SIMPLIFICADO",
                "validade_meses": 12,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": True,
                "edital_pdf_sha256": "a" * 64,
                "motivo": "Ajuste de vagas de PROF-01 e retirada do cargo PROF-TEMP no rascunho",
                "expected_updated_at": created_data["updated_at"],
                "cargos": [
                    {
                        "codigo": "PROF-01",
                        "nome": "Professor Anos Iniciais",
                        "escolaridade": "Licenciatura em Pedagogia",
                        "carga_horaria": "20h",
                        "remuneracao_inicial": "2433.89",
                        "taxa_inscricao": "100.00",
                        "vagas_ac": 14,
                        "vagas_pcd": 1,
                        "vagas_ppp": 0,
                        "cadastro_reserva": 20,
                        "possui_cadastro_reserva": True,
                    }
                ],
                "etapas_cronograma": [
                    {
                        "codigo_etapa": "INSCRICAO",
                        "titulo": "Período de Inscrições",
                        "inicio_em": ini_original.isoformat(),
                        "fim_em": fim_original.isoformat(),
                    }
                ],
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g2_duplo}",
    )
    assert resp_edit_draft.status_code == 200
    edited_draft = resp_edit_draft.json()
    assert edited_draft["versao_vigente"] == 1
    assert edited_draft["ultimo_editor_id"] == "staff:gestor.editor2"
    assert len(edited_draft["cargos"]) == 1

    # 3. Bloqueio SoD: `gestor.editor2` NÃO pode homologar a publicação após ter sido último editor
    resp_self_approve = client.post(
        "/api/v1/gestao/editais/certames/PMPE-010-2026/transicionar",
        data=json.dumps({"novo_status": "PUBLICADO", "motivo": "Tentativa de auto-aprovar edição"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g2_duplo}",
    )
    assert resp_self_approve.status_code == 403

    # 4. Terceiro operador (`homologador.isento`) homologa e abre inscrições
    assert (
        client.post(
            "/api/v1/gestao/editais/certames/PMPE-010-2026/transicionar",
            data=json.dumps({"novo_status": "PUBLICADO", "motivo": "Aprovação de homologação"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {token_h3}",
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/gestao/editais/certames/PMPE-010-2026/transicionar",
            data=json.dumps({"novo_status": "INSCRICOES_ABERTAS", "motivo": "Abertura oficial"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {token_h3}",
        ).status_code
        == 200
    )

    # 5. Candidato se inscreve em PROF-01
    cpf_cand = _gerar_cpf_valido("618293745")
    cand_token = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "JOAO BATISTA ALVES",
                "cpf": cpf_cand,
                "email": "joao.edicao@exemplo.local",
                "data_nascimento": "1988-03-22",
                "telefone_principal": "(86) 99945-6789",
                "cep": "64230-000",
                "logradouro": "Rua Dom Pedro II",
                "numero": "320",
                "bairro": "Centro",
                "cidade": "Buriti dos Lopes",
                "uf": "PI",
                "senha": "CandPassword@2026",
            }
        ),
        content_type="application/json",
    ).json()["token"]

    assert (
        client.post(
            "/api/v1/inscricoes/me/inscrever",
            data=json.dumps(
                {
                    "certame_slug": slug,
                    "cargo_codigo": "PROF-01",
                    "modalidade_solicitada": "AC",
                    "declaracao_veracidade": True,
                }
            ),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {cand_token}",
        ).status_code
        == 201
    )

    # 6. Em edital já publicado: bloqueia edição sem justificativa e bloqueia remoção de PROF-01
    resp_sem_motivo = client.put(
        "/api/v1/gestao/editais/certames/PMPE-010-2026",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "titulo": "Seletivo Simplificado Revisado",
                "numero_edital": "010/2026",
                "modalidade_certame": "PROCESSO_SELETIVO_SIMPLIFICADO",
                "validade_meses": 24,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": True,
                "edital_pdf_sha256": "a" * 64,
                "motivo": "curto",
                "cargos": edited_draft["cargos"],
                "etapas_cronograma": [
                    {
                        "codigo_etapa": "INSCRICAO",
                        "titulo": "Período de Inscrições",
                        "inicio_em": ini_original.isoformat(),
                        "fim_em": fim_original.isoformat(),
                    }
                ],
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g1}",
    )
    assert resp_sem_motivo.status_code == 422

    resp_remove_cargo_com_inscrito = client.put(
        "/api/v1/gestao/editais/certames/PMPE-010-2026",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "titulo": "Seletivo Simplificado Revisado",
                "numero_edital": "010/2026",
                "modalidade_certame": "PROCESSO_SELETIVO_SIMPLIFICADO",
                "validade_meses": 12,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": True,
                "edital_pdf_sha256": "a" * 64,
                "motivo": "Tentativa indevida de substituir cargo que já possui candidato inscrito",
                "cargos": [
                    {
                        "codigo": "OUTRO-01",
                        "nome": "Outro Cargo",
                        "escolaridade": "Superior",
                        "carga_horaria": "20h",
                        "remuneracao_inicial": "2433.89",
                        "taxa_inscricao": "100.00",
                        "vagas_ac": 1,
                        "vagas_pcd": 0,
                        "vagas_ppp": 0,
                        "cadastro_reserva": 5,
                        "possui_cadastro_reserva": True,
                    }
                ],
                "etapas_cronograma": [
                    {
                        "codigo_etapa": "INSCRICAO",
                        "titulo": "Período de Inscrições",
                        "inicio_em": ini_original.isoformat(),
                        "fim_em": fim_original.isoformat(),
                    }
                ],
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g1}",
    )
    assert resp_remove_cargo_com_inscrito.status_code == 422
    assert "PROF-01" in resp_remove_cargo_com_inscrito.json()["detail"]

    # 7. Edição válida pós-publicação: prorroga inscrições, incrementa v1 -> v2 e mantém superseded
    novo_fim = fim_original + timedelta(days=4)
    resp_edit_pub = client.put(
        "/api/v1/gestao/editais/certames/PMPE-010-2026",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "titulo": "Seletivo Simplificado Revisado",
                "numero_edital": "010/2026",
                "modalidade_certame": "PROCESSO_SELETIVO_SIMPLIFICADO",
                "validade_meses": 12,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": True,
                "edital_pdf_sha256": "b" * 64,
                "motivo": "Retificação nº 01 — Prorrogação do prazo de inscrições em 4 dias",
                "cargos": edited_draft["cargos"],
                "etapas_cronograma": [
                    {
                        "codigo_etapa": "INSCRICAO",
                        "titulo": "Período de Inscrições Prorrogado",
                        "inicio_em": ini_original.isoformat(),
                        "fim_em": novo_fim.isoformat(),
                    }
                ],
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g1}",
    )
    assert resp_edit_pub.status_code == 200
    assert resp_edit_pub.json()["versao_vigente"] == 2
    assert EtapaCronograma.objects.filter(superseded_by__isnull=False).count() == 1

    # 8. Consulta do Histórico retorna quem editou, antes, depois, datas e hash HMAC
    resp_hist = client.get(
        "/api/v1/gestao/editais/certames/PMPE-010-2026/historico",
        HTTP_AUTHORIZATION=f"Bearer {token_h3}",
    )
    assert resp_hist.status_code == 200
    hist_body = resp_hist.json()
    assert len(hist_body["revisoes"]) == 5
    ultima_rev = hist_body["revisoes"][0]
    assert ultima_rev["tipo_evento"] == "EDICAO_PUBLICADO_VERSIONADA"
    assert ultima_rev["actor_id"] == "staff:gestor.criador"
    assert ultima_rev["versao_antes"] == 1
    assert ultima_rev["versao_depois"] == 2
    assert len(ultima_rev["audit_entry_hash"]) == 64
    campos_mudados = {d["campo"]: (d["antes"], d["depois"]) for d in ultima_rev["diff_campos"]}
    assert campos_mudados["edital_pdf_sha256"] == ("a" * 64, "b" * 64)
    assert "fim_em" in campos_mudados

    # 9. Comprova imutabilidade de CertameEdicaoHistorico e integridade da cadeia HMAC
    rev_obj = CertameEdicaoHistorico.objects.first()
    assert rev_obj is not None
    with pytest.raises(PermissionDenied):
        rev_obj.delete()
    with pytest.raises(PermissionDenied):
        CertameEdicaoHistorico.objects.all().delete()
    with pytest.raises(PermissionDenied):
        CertameEdicaoHistorico.objects.update(motivo="Adulterado")

    resp_chain = client.get(
        "/api/v1/gestao/auditoria/verificar-integridade",
        HTTP_AUTHORIZATION=f"Bearer {token_h3}",
    )
    assert resp_chain.status_code == 200
    assert resp_chain.json()["chain_intact"] is True
