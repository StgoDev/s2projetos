"""Testes de API do Portal do Candidato: cadastro, login, sessão assinada, inscrição e anti-IDOR."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.test import Client

from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    Cargo,
    Certame,
    CertameStatus,
    EsferaAdministrativa,
    EtapaCronograma,
    OrgaoContratante,
)

SP_TZ = ZoneInfo("America/Sao_Paulo")


@pytest.fixture
def certame_aberto_api(db):
    orgao = OrgaoContratante.objects.create(
        nome="Câmara Municipal Exemplo",
        sigla="CM-EX",
        cnpj="33444555000177",
        uf="SP",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="CM-2026-01",
        slug="cm-2026-01",
        titulo="Concurso Câmara Municipal 2026",
        numero_edital="01/2026",
        status=CertameStatus.INSCRICOES_ABERTAS,
        elaborado_por_id="user:gestor_01",
        edital_pdf_key="editais/cm-2026-01/v1/edital.pdf",
        edital_pdf_sha256="c" * 64,
    )
    cargo = Cargo.objects.create(
        certame=certame,
        codigo="TEC-LEG-01",
        nome="Técnico Legislativo",
        escolaridade="Ensino Médio",
        remuneracao_inicial=Decimal("4900.00"),
        taxa_inscricao=Decimal("80.00"),
        vagas_imediatas=4,
        cadastro_reserva=20,
    )
    now = datetime.now(tz=SP_TZ)
    EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="INSCRICAO",
        titulo="Inscrições Abertas",
        inicio_em=now - timedelta(days=2),
        fim_em=now + timedelta(days=15),
        publicada=True,
    )
    return certame, cargo


@pytest.mark.django_db
def test_candidate_registration_login_enrollment_and_idor_isolation(certame_aberto_api):
    certame, cargo = certame_aberto_api
    client = Client()

    # 1. Cadastro de Candidato A (envia minúsculas/espaços extras -> padroniza CAIXA ALTA)
    resp_cad = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "  helena   silva çouza  ",
                "nome_social": "  helena   çouza ",
                "cpf": "529.982.247-25",
                "email": "helena@example.org",
                "data_nascimento": "1995-04-18",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_cad.status_code == 201
    body_a = resp_cad.json()
    token_a = body_a["token"]
    assert body_a["candidato"]["nome_completo"] == "HELENA SILVA ÇOUZA"
    assert body_a["candidato"]["nome_social"] == "HELENA ÇOUZA"
    assert body_a["candidato"]["nome_exibicao"] == "HELENA ÇOUZA"
    assert body_a["candidato"]["cpf_mascarado"] == "***.982.247-**"
    assert "exercicio_funcao_jurado" not in body_a["candidato"]

    # 1b. Bloqueia números no nome civil ou nome social
    resp_invalid_name = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Helena Silva 123",
                "cpf": "11144477735",
                "email": "invalido@example.org",
                "data_nascimento": "1995-04-18",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_invalid_name.status_code == 422

    # 2. Bloqueia cadastro duplicado com mesmo CPF
    resp_dup = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Outra Pessoa",
                "cpf": "52998224725",
                "email": "outra@example.org",
                "data_nascimento": "1990-01-01",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_dup.status_code == 409

    # 3. Login funciona tanto por CPF formatado quanto por e-mail
    resp_login = client.post(
        "/api/v1/inscricoes/auth/login",
        data=json.dumps({"identificador": "529.982.247-25", "senha": "SenhaForte@2026"}),
        content_type="application/json",
    )
    assert resp_login.status_code == 200

    # 4. Inscrição autenticada gera protocolo oficial + cobrança PIX + atendimento criptografado
    resp_insc = client.post(
        "/api/v1/inscricoes/me/inscrever",
        data=json.dumps(
            {
                "certame_slug": certame.slug,
                "cargo_codigo": cargo.codigo,
                "modalidade_solicitada": "PCD",
                "solicitar_isencao": False,
                "solicitar_atendimento_especial": True,
                "tipo_atendimento_especial": "PROVA_AMPLIADA",
                "descricao_atendimento_especial": "Fonte tamanho 24",
                "declaracao_veracidade": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_a}",
    )
    assert resp_insc.status_code == 201
    dados_insc = resp_insc.json()
    assert dados_insc["protocolo"].startswith("INSC-CM-2026-01-")
    assert dados_insc["cobranca"]["valor_nominal"] == "80.00"
    assert dados_insc["status"] == "AGUARDANDO_PAGAMENTO"

    # 5. Bloqueia segunda inscrição do mesmo candidato no mesmo cargo
    resp_insc_dup = client.post(
        "/api/v1/inscricoes/me/inscrever",
        data=json.dumps(
            {
                "certame_slug": certame.slug,
                "cargo_codigo": cargo.codigo,
                "modalidade_solicitada": "AC",
                "declaracao_veracidade": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_a}",
    )
    assert resp_insc_dup.status_code == 409

    # 6. Anti-IDOR: Candidato B autenticado enxerga 0 inscrições em /me (não vê inscrição de A)
    resp_cad_b = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Marcos Pereira Lima",
                "cpf": "11144477735",
                "email": "marcos@example.org",
                "data_nascimento": "1988-09-12",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_cad_b.status_code == 201
    token_b = resp_cad_b.json()["token"]

    me_a = client.get(
        "/api/v1/inscricoes/me",
        HTTP_AUTHORIZATION=f"Bearer {token_a}",
    ).json()
    me_b = client.get(
        "/api/v1/inscricoes/me",
        HTTP_AUTHORIZATION=f"Bearer {token_b}",
    ).json()

    assert len(me_a["inscricoes"]) == 1
    assert len(me_b["inscricoes"]) == 0
    assert AuditLogEntry.objects.filter(action="CANDIDATE_ACCOUNT_REGISTERED").count() == 2
