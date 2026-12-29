"""Testes da Prévia `SSR Público`, Liberação Externa e Contingência (`Tornar indisponível`)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.test import Client

from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    CertameEdicaoHistorico,
    EsferaAdministrativa,
    OrgaoContratante,
    TipoEventoEdicaoCertame,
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
def test_previa_ssr_publico_contingencia_retirada_imediata_e_liberacao_auditada():
    client = Client()
    token_gestor = _criar_operador("gestor.visib", SystemRole.GESTOR_EDITAL)
    token_homol = _criar_operador("homol.visib", SystemRole.HOMOLOGADOR)

    orgao = OrgaoContratante.objects.create(
        nome="Prefeitura Municipal de Contingência Teste",
        sigla="PMCT-PI",
        cnpj="22333444000199",
        uf="PI",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )

    now = datetime.now(tz=SP_TZ).replace(microsecond=0)
    ini_insc = (now - timedelta(hours=2)).isoformat()
    fim_insc = (now + timedelta(days=12)).isoformat()

    # 1. Criação do rascunho nasce com visivel_externamente=False
    resp_create = client.post(
        "/api/v1/gestao/editais/certames",
        data=json.dumps(
            {
                "orgao_id": str(orgao.pk),
                "codigo": "PMCT-001-2027",
                "titulo": "Concurso Público Contingência e Prévia SSR",
                "numero_edital": "001/2027",
                "modalidade_certame": "CONCURSO_PUBLICO",
                "validade_meses": 24,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": False,
                "edital_pdf_sha256": "b" * 64,
                "cargos": [
                    {
                        "codigo": "ADM-01",
                        "nome": "Analista Administrativo",
                        "escolaridade": "Ensino Superior Completo",
                        "carga_horaria": "40h",
                        "remuneracao_inicial": "4500.00",
                        "taxa_inscricao": "90.00",
                        "vagas_ac": 3,
                        "vagas_pcd": 1,
                        "vagas_ppp": 1,
                        "cadastro_reserva": 10,
                        "possui_cadastro_reserva": True,
                    }
                ],
                "etapas_cronograma": [
                    {
                        "codigo_etapa": "INSCRICAO",
                        "titulo": "Período de Inscrições",
                        "inicio_em": ini_insc,
                        "fim_em": fim_insc,
                    }
                ],
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_create.status_code == 201
    cert_created = resp_create.json()
    slug = cert_created["slug"]
    assert cert_created["status"] == "RASCUNHO"
    assert cert_created["visivel_externamente"] is False

    # 2. Público externo recebe 404, mas Gestão Interna enxerga prévia completa em `preview-ssr`
    assert client.get(f"/api/v1/editais/{slug}").status_code == 404
    assert client.get("/api/v1/editais/").json() == []

    resp_preview_draft = client.get(
        f"/api/v1/gestao/editais/preview-ssr/{slug}",
        HTTP_AUTHORIZATION=f"Bearer {token_homol}",
    )
    assert resp_preview_draft.status_code == 200
    preview_json = resp_preview_draft.json()
    assert preview_json["codigo"] == "PMCT-001-2027"
    assert preview_json["visivel_externamente"] is False
    assert preview_json["permite_homologar"] is True
    assert len(preview_json["cargos"]) == 1

    # 3. Gestor criador NÃO pode homologar e liberar rascunho (SoD / RBAC)
    resp_gestor_try = client.post(
        "/api/v1/gestao/editais/certames/PMCT-001-2027/visibilidade-externa",
        data=json.dumps(
            {
                "visivel_externamente": True,
                "homologar_se_rascunho": True,
                "motivo": "Tentativa sem papel homologador",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_gestor_try.status_code == 403

    # 4. Homologador aprova e libera direto a partir da prévia SSR Público + abre inscrições
    resp_homol_release = client.post(
        "/api/v1/gestao/editais/certames/PMCT-001-2027/visibilidade-externa",
        data=json.dumps(
            {
                "visivel_externamente": True,
                "homologar_se_rascunho": True,
                "motivo": "Conferido no SSR Público e liberado",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_homol}",
    )
    assert resp_homol_release.status_code == 200
    assert resp_homol_release.json()["status"] == "PUBLICADO"
    assert resp_homol_release.json()["visivel_externamente"] is True

    assert (
        client.post(
            "/api/v1/gestao/editais/certames/PMCT-001-2027/transicionar",
            data=json.dumps({"novo_status": "INSCRICOES_ABERTAS", "motivo": "Abertura"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {token_homol}",
        ).status_code
        == 200
    )

    # Edital agora está NO AR em todas as superfícies externas
    assert len(client.get("/api/v1/editais/").json()) == 1
    assert client.get(f"/api/v1/editais/{slug}").status_code == 200
    assert len(client.get("/api/v1/inscricoes/editais-abertos").json()) == 1

    # 5. CONTINGÊNCIA: tentativa sem motivo suficiente é recusada (422)
    resp_short_reason = client.post(
        "/api/v1/gestao/editais/certames/PMCT-001-2027/visibilidade-externa",
        data=json.dumps({"visivel_externamente": False, "motivo": "curto"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_short_reason.status_code == 422

    # Retirada imediata do ar com motivo válido de contingência
    motivo_contingencia = "Solicitação urgente do órgão para ajuste de anexo normativo."
    resp_pull_down = client.post(
        "/api/v1/gestao/editais/certames/PMCT-001-2027/visibilidade-externa",
        data=json.dumps(
            {
                "visivel_externamente": False,
                "motivo": motivo_contingencia,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_pull_down.status_code == 200
    pulled_json = resp_pull_down.json()
    assert pulled_json["visivel_externamente"] is False
    assert pulled_json["status"] == "INSCRICOES_ABERTAS"  # Status normativo preservado!
    assert pulled_json["ocultado_motivo"] == motivo_contingencia

    # 6. Valida bloqueio externo IMEDIATO em listagens, detalhe público, PDF e inscrição
    assert client.get("/api/v1/editais/").json() == []
    assert client.get(f"/api/v1/editais/{slug}").status_code == 404
    assert client.get(f"/api/v1/editais/{slug}/pdf").status_code == 404
    assert client.get("/api/v1/inscricoes/editais-abertos").json() == []

    cpf_cand = _gerar_cpf_valido("739182645")
    cand_token = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "CARLOS EDUARDO ROCHA",
                "cpf": cpf_cand,
                "email": "carlos.contingencia@exemplo.local",
                "data_nascimento": "1992-07-19",
                "telefone_principal": "(86) 99967-8901",
                "cep": "64230-000",
                "logradouro": "Avenida Independencia",
                "numero": "410",
                "bairro": "Centro",
                "cidade": "Buriti dos Lopes",
                "uf": "PI",
                "senha": "CandPassword@2026",
            }
        ),
        content_type="application/json",
    ).json()["token"]

    resp_insc_blocked = client.post(
        "/api/v1/inscricoes/me/inscrever",
        data=json.dumps(
            {
                "certame_slug": slug,
                "cargo_codigo": "ADM-01",
                "modalidade_solicitada": "AC",
                "declaracao_veracidade": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {cand_token}",
    )
    assert resp_insc_blocked.status_code == 422

    # Enquanto fora do ar, a prévia `SSR Público` CONTINUA disponível para a Gestão Interna!
    resp_preview_contingency = client.get(
        f"/api/v1/gestao/editais/preview-ssr/{slug}",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_preview_contingency.status_code == 200
    assert resp_preview_contingency.json()["visivel_externamente"] is False
    assert resp_preview_contingency.json()["ocultado_motivo"] == motivo_contingencia

    # 7. Reativação (`Liberar Edital`) restaura imediatamente o portal e novas inscrições
    resp_reactivate = client.post(
        "/api/v1/gestao/editais/certames/PMCT-001-2027/visibilidade-externa",
        data=json.dumps(
            {
                "visivel_externamente": True,
                "motivo": "Contingência encerrada após conferência no SSR Público.",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert resp_reactivate.status_code == 200
    assert resp_reactivate.json()["visivel_externamente"] is True
    assert resp_reactivate.json()["ocultado_motivo"] == ""

    assert len(client.get("/api/v1/editais/").json()) == 1
    assert client.get(f"/api/v1/editais/{slug}").status_code == 200
    assert (
        client.post(
            "/api/v1/inscricoes/me/inscrever",
            data=json.dumps(
                {
                    "certame_slug": slug,
                    "cargo_codigo": "ADM-01",
                    "modalidade_solicitada": "AC",
                    "declaracao_veracidade": True,
                }
            ),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {cand_token}",
        ).status_code
        == 201
    )

    # 8. Trilha dupla de auditoria append-only (AuditLogEntry HMAC + CertameEdicaoHistorico)
    assert (
        AuditLogEntry.objects.filter(
            action="CERTAME_EXTERNAL_VISIBILITY_CHANGED",
        ).count()
        >= 3
    )
    assert (
        CertameEdicaoHistorico.objects.filter(
            certame__codigo="PMCT-001-2027",
            tipo_evento=TipoEventoEdicaoCertame.ALTERACAO_VISIBILIDADE_EXTERNA,
        ).count()
        >= 3
    )
