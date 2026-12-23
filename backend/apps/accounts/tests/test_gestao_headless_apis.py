"""Testes ponta a ponta da Gestão Interna Headless: RBAC, SoD e cadeia HMAC."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.test import Client

from apps.accounts.models import RoleAssignment, SystemRole
from apps.editais.models import EsferaAdministrativa, OrgaoContratante

SP_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()


@pytest.fixture
def equipe_rbac(db):
    def _criar(uname: str, role: str):
        u = User.objects.create_user(
            username=uname,
            email=f"{uname}@s2projetos.local",
            password="StaffPass@2026",
        )
        RoleAssignment.objects.create(
            user=u,
            role=role,
            assigned_by_id="test:bootstrap",
            active=True,
        )
        return u

    gestor = _criar("gestor.teste", SystemRole.GESTOR_EDITAL)
    homologador = _criar("homologador.teste", SystemRole.HOMOLOGADOR)
    avaliador = _criar("avaliador.teste", SystemRole.AVALIADOR)
    auditor = _criar("auditor.teste", SystemRole.AUDITOR_CONTROLE_INTERNO)
    cand_user = _criar("candidato.puro", SystemRole.CANDIDATO)
    orgao = OrgaoContratante.objects.create(
        nome="Autarquia Estadual Teste",
        sigla="AET-SP",
        cnpj="44555666000188",
        uf="SP",
        esfera=EsferaAdministrativa.ESTADUAL,
    )
    return {
        "gestor": gestor,
        "homologador": homologador,
        "avaliador": avaliador,
        "auditor": auditor,
        "candidato": cand_user,
        "orgao": orgao,
    }


def _staff_login(client: Client, username: str) -> tuple[int, dict]:
    resp = client.post(
        "/api/v1/gestao/auth/login",
        data=json.dumps({"identificador": username, "senha": "StaffPass@2026"}),
        content_type="application/json",
    )
    return resp.status_code, resp.json()


@pytest.mark.django_db
def test_headless_gestao_rbac_sod_and_hmac_chain_verification(equipe_rbac):
    client = Client()
    orgao = equipe_rbac["orgao"]

    # 1. Conta com papel exclusivo CANDIDATO é bloqueada no login administrativo (403)
    code_cand, _ = _staff_login(client, "candidato.puro")
    assert code_cand == 403

    # 2. GESTOR_EDITAL autentica e cria rascunho de certame via API Headless
    code_g, data_g = _staff_login(client, "gestor.teste")
    assert code_g == 200
    token_gestor = data_g["token"]

    now = datetime.now(tz=SP_TZ)
    resp_create = client.post(
        "/api/v1/gestao/editais/certames",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "codigo": "AET-2026-99",
                "titulo": "Concurso Autarquia 2026",
                "numero_edital": "99/2026",
                "edital_pdf_sha256": "f" * 64,
                "cargo_codigo": "AUD-01",
                "cargo_nome": "Auditor Público",
                "remuneracao_inicial": "12400.00",
                "taxa_inscricao": "140.00",
                "vagas_ac": 5,
                "vagas_ppp": 2,
                "vagas_pcd": 1,
                "cadastro_reserva": 15,
                "inscricao_inicio": (now - timedelta(hours=1)).isoformat(),
                "inscricao_fim": (now + timedelta(days=20)).isoformat(),
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_create.status_code == 201
    assert resp_create.json()["status"] == "RASCUNHO"

    # 3. GESTOR_EDITAL bloqueado ao tentar homologar publicação (exige HOMOLOGADOR distinto)
    resp_self_pub = client.post(
        "/api/v1/gestao/editais/certames/AET-2026-99/transicionar",
        data=json.dumps(
            {"novo_status": "PUBLICADO", "motivo": "Tentativa sem segregação de funções"}
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_self_pub.status_code == 403

    # 4. AVALIADOR bloqueado ao tentar acessar módulo financeiro/inscrições (Segregação RBAC)
    _, data_av = _staff_login(client, "avaliador.teste")
    resp_av_forbidden = client.get(
        "/api/v1/gestao/inscricoes/",
        HTTP_AUTHORIZATION=f"Bearer {data_av['token']}",
    )
    assert resp_av_forbidden.status_code == 403

    # 5. HOMOLOGADOR distinto aprova a publicação em dupla custódia com sucesso
    _, data_h = _staff_login(client, "homologador.teste")
    resp_pub = client.post(
        "/api/v1/gestao/editais/certames/AET-2026-99/transicionar",
        data=json.dumps({"novo_status": "PUBLICADO", "motivo": "Homologado após parecer jurídico"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {data_h['token']}",
    )
    assert resp_pub.status_code == 200
    assert resp_pub.json()["status"] == "PUBLICADO"

    # 6. AUDITOR_CONTROLE_INTERNO executa verificação matemática da cadeia HMAC-SHA256
    _, data_aud = _staff_login(client, "auditor.teste")
    resp_chain = client.get(
        "/api/v1/gestao/auditoria/verificar-integridade",
        HTTP_AUTHORIZATION=f"Bearer {data_aud['token']}",
    )
    assert resp_chain.status_code == 200
    chain_body = resp_chain.json()
    assert chain_body["chain_intact"] is True
    assert chain_body["verified_entries"] >= 5
    assert chain_body["broken_at_id"] is None
