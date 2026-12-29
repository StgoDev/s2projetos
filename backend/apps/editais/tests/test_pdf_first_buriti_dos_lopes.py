"""Testes do fluxo PDF-First usando o Edital real nº 002/2026 (Buriti dos Lopes - PI)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.lgpd import compute_sha256_bytes
from apps.editais.pdf_extractor import extrair_metadados_edital_pdf

SP_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()
FIXTURE_PDF = (
    Path(__file__).resolve().parents[1]
    / "fixtures"
    / "edital_buriti_dos_lopes_002_2026.pdf"
)


def _gerar_cpf_valido(nove_digitos: str) -> str:
    digs = [int(c) for c in nove_digitos]
    for idx in (9, 10):
        soma = sum(digs[i] * ((idx + 1) - i) for i in range(idx))
        digs.append(((soma * 10) % 11) % 10)
    return "".join(str(d) for d in digs)


def test_pdf_extractor_parses_real_buriti_dos_lopes_edital():
    assert FIXTURE_PDF.exists(), "Fixture do PDF oficial de Buriti dos Lopes deve existir."
    raw_pdf = FIXTURE_PDF.read_bytes()
    res = extrair_metadados_edital_pdf(raw_pdf)

    assert res.paginas == 26
    assert res.orgao.cnpj == "06554455000135"
    assert res.orgao.uf == "PI"
    assert res.orgao.esfera == "MUNICIPAL"
    assert "Buriti dos Lopes" in res.orgao.nome
    assert res.numero_edital == "002/2026"
    assert res.modalidade_certame == "PROCESSO_SELETIVO_SIMPLIFICADO"
    assert res.validade_meses == 12
    assert res.metodos_pagamento_aceitos == ["BOLETO"]
    assert res.exige_titulos_na_inscricao is True
    assert res.contato_oficial_email == "seletivosemedburitidoslopes@gmail.com"

    # Valida os 9 cargos oficiais do Anexo I + Anexo II (36 AC + 2 PcD = 38 vagas imediatas)
    assert len(res.cargos) == 9
    assert sum(c.vagas_ac for c in res.cargos) == 36
    assert sum(c.vagas_pcd for c in res.cargos) == 2
    assert res.cargos[0].codigo == "PROF-01"
    assert res.cargos[0].vagas_ac == 14
    assert res.cargos[0].vagas_pcd == 1
    assert res.cargos[0].carga_horaria == "20h"
    assert res.cargos[0].remuneracao_inicial == Decimal("2433.89")
    assert res.cargos[0].taxa_inscricao == Decimal("100.00")
    assert "Ciências" in res.cargos[8].nome

    # Valida o Cronograma Físico e a autocorreção do erro material "21.01.2026" -> "2027-01-21"
    assert len(res.cronograma) >= 18
    codigos_etapas = [e.codigo_etapa for e in res.cronograma]
    assert "INSCRICAO" in codigos_etapas
    assert "ISENCAO" in codigos_etapas
    etapa_res_didatica = next(
        e for e in res.cronograma if e.codigo_etapa == "RESULTADO_PRELIMINAR_DIDATICA"
    )
    assert etapa_res_didatica.inicio_em.startswith("2027-01-21")
    assert any("21.01.2026" in a for a in res.alertas)


@pytest.mark.django_db
def test_pdf_first_end_to_end_upload_draft_secrecy_homologation_and_boleto_only():
    client = Client()
    gestor = User.objects.create_user("gestor.pdf", "gpdf@s2.local", "S2Pass@2026")
    homologador = User.objects.create_user("homolog.pdf", "hpdf@s2.local", "S2Pass@2026")
    RoleAssignment.objects.create(
        user=gestor,
        role=SystemRole.GESTOR_EDITAL,
        assigned_by_id="test",
        active=True,
    )
    RoleAssignment.objects.create(
        user=homologador,
        role=SystemRole.HOMOLOGADOR,
        assigned_by_id="test",
        active=True,
    )

    token_g = client.post(
        "/api/v1/gestao/auth/login",
        data=json.dumps({"identificador": "gestor.pdf", "senha": "S2Pass@2026"}),
        content_type="application/json",
    ).json()["token"]
    token_h = client.post(
        "/api/v1/gestao/auth/login",
        data=json.dumps({"identificador": "homolog.pdf", "senha": "S2Pass@2026"}),
        content_type="application/json",
    ).json()["token"]

    raw_pdf = FIXTURE_PDF.read_bytes()
    expected_sha = compute_sha256_bytes(raw_pdf)

    # 1. Upload e análise assistida do PDF oficial pelo GESTOR_EDITAL
    upload = SimpleUploadedFile(
        "Edital_Buriti_dos_Lopes_2027.pdf",
        raw_pdf,
        content_type="application/pdf",
    )
    resp_analise = client.post(
        "/api/v1/gestao/editais/analisar-pdf",
        data={"arquivo": upload},
        HTTP_AUTHORIZATION=f"Bearer {token_g}",
    )
    assert resp_analise.status_code == 200
    analise_json = resp_analise.json()
    assert analise_json["pdf_sha256"] == expected_sha
    assert len(analise_json["sugestao_cargos"]) == 9
    assert analise_json["metodos_pagamento_aceitos"] == ["BOLETO"]

    # 2. Cadastro rápido do Órgão Contratante extraído do PDF
    resp_org = client.post(
        "/api/v1/gestao/editais/orgaos",
        data=json.dumps(analise_json["sugestao_orgao"]),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g}",
    )
    assert resp_org.status_code == 201
    orgao_id = resp_org.json()["id"]

    # 3. Criação atômica do rascunho multi-cargo + cronograma real
    now = datetime.now(tz=SP_TZ)
    etapas_payload = analise_json["sugestao_cronograma"]
    for et in etapas_payload:
        if et["codigo_etapa"] == "INSCRICAO":
            et["inicio_em"] = (now - timedelta(hours=1)).isoformat()
            et["fim_em"] = (now + timedelta(days=10)).isoformat()

    resp_cert = client.post(
        "/api/v1/gestao/editais/certames",
        data=json.dumps(
            {
                "orgao_id": orgao_id,
                "codigo": analise_json["codigo_sugerido"],
                "titulo": analise_json["titulo_sugerido"],
                "numero_edital": analise_json["numero_edital"],
                "modalidade_certame": analise_json["modalidade_certame"],
                "validade_meses": analise_json["validade_meses"],
                "metodos_pagamento_aceitos": analise_json["metodos_pagamento_aceitos"],
                "exige_titulos_na_inscricao": analise_json["exige_titulos_na_inscricao"],
                "contato_oficial_email": analise_json["contato_oficial_email"],
                "edital_pdf_sha256": analise_json["pdf_sha256"],
                "cargos": analise_json["sugestao_cargos"],
                "etapas_cronograma": etapas_payload,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_g}",
    )
    assert resp_cert.status_code == 201
    cert_json = resp_cert.json()
    slug = cert_json["slug"]
    codigo = cert_json["codigo"]
    assert len(cert_json["cargos"]) == 9

    # 4. Sigilo pré-publicação: público recebe 404 enquanto RASCUNHO, mas HOMOLOGADOR vê preview
    resp_pub_draft = client.get(f"/api/v1/editais/{slug}/pdf")
    assert resp_pub_draft.status_code == 404

    resp_staff_preview = client.get(
        f"/api/v1/gestao/editais/pdf-preview/{expected_sha}",
        HTTP_AUTHORIZATION=f"Bearer {token_h}",
    )
    assert resp_staff_preview.status_code == 200
    assert compute_sha256_bytes(resp_staff_preview.content) == expected_sha

    # 5. Homologação e abertura -> PDF público liberado com SHA-256 idêntico
    assert (
        client.post(
            f"/api/v1/gestao/editais/certames/{codigo}/transicionar",
            data=json.dumps({"novo_status": "PUBLICADO", "motivo": "Homologação oficial"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {token_h}",
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/gestao/editais/certames/{codigo}/transicionar",
            data=json.dumps({"novo_status": "INSCRICOES_ABERTAS", "motivo": "Abertura"}),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {token_h}",
        ).status_code
        == 200
    )

    resp_pub_pdf = client.get(f"/api/v1/editais/{slug}/pdf")
    assert resp_pub_pdf.status_code == 200
    assert resp_pub_pdf["X-Document-SHA256"] == expected_sha
    assert compute_sha256_bytes(resp_pub_pdf.content) == expected_sha

    # 6. Candidato se inscreve em PROF-01: cobrança emitida exclusivamente como BOLETO (sem PIX!)
    cpf_cand = _gerar_cpf_valido("527481930")
    resp_cad = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "MARIA FRANCISCA COSTA",
                "cpf": cpf_cand,
                "email": "maria.buriti@exemplo.local",
                "data_nascimento": "1991-05-14",
                "telefone_principal": "(86) 99956-7890",
                "cep": "64230-000",
                "logradouro": "Rua Tiradentes",
                "numero": "54",
                "bairro": "Centro",
                "cidade": "Buriti dos Lopes",
                "uf": "PI",
                "senha": "CandPassword@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_cad.status_code == 201
    cand_token = resp_cad.json()["token"]

    resp_insc = client.post(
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
    )
    assert resp_insc.status_code == 201
    insc_json = resp_insc.json()
    assert insc_json["cobranca"]["metodo"] == "BOLETO"
    assert insc_json["cobranca"]["txid_pix"] == ""
    assert insc_json["cobranca"]["valor_nominal"] == "100.00"
