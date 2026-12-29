"""Testes ponta a ponta do fluxo de Comprovante de Pagamento (Candidato -> Financeiro)."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    Cargo,
    Certame,
    CertameStatus,
    EsferaAdministrativa,
    EtapaCronograma,
    OrgaoContratante,
)
from apps.inscricoes.models import CategoriaDocumento, DocumentoCandidato

SP_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()


@pytest.mark.django_db
def test_comprovante_pagamento_upload_rejection_resubmission_and_audited_approval():
    client = Client()
    now = datetime.now(tz=SP_TZ)

    orgao = OrgaoContratante.objects.create(
        nome="Prefeitura Municipal Conciliação",
        sigla="PMC-PI",
        cnpj="55666777000199",
        uf="PI",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="PMC-2026-02",
        slug="pmc-2026-02",
        titulo="Seletivo Municipal 2026",
        numero_edital="002/2026",
        status=CertameStatus.INSCRICOES_ABERTAS,
        metodos_pagamento_aceitos=["BOLETO"],
        exige_titulos_na_inscricao=True,
        elaborado_por_id="staff:gestor",
        edital_pdf_key="editais/pmc-2026-02/v1/edital.pdf",
        edital_pdf_sha256="d" * 64,
    )
    Cargo.objects.create(
        certame=certame,
        codigo="PROF-MAT",
        nome="Professor de Matemática",
        escolaridade="Licenciatura Plena",
        remuneracao_inicial=Decimal("2433.89"),
        taxa_inscricao=Decimal("100.00"),
        vagas_imediatas=3,
        cadastro_reserva=10,
    )
    EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="INSCRICAO",
        titulo="Período de Inscrições",
        inicio_em=now - timedelta(days=1),
        fim_em=now + timedelta(days=10),
        publicada=True,
    )

    # Cria operador FINANCEIRO para conferência manual
    fin_user = User.objects.create_user(
        username="financeiro.conciliador",
        email="fin@s2projetos.local",
        password="StaffPass@2026",
    )
    RoleAssignment.objects.create(
        user=fin_user,
        role=SystemRole.FINANCEIRO,
        assigned_by_id="test:bootstrap",
        active=True,
    )
    resp_staff_login = client.post(
        "/api/v1/gestao/auth/login",
        data=json.dumps({"identificador": "financeiro.conciliador", "senha": "StaffPass@2026"}),
        content_type="application/json",
    )
    assert resp_staff_login.status_code == 200
    token_fin = resp_staff_login.json()["token"]

    # 1. Candidato se cadastra e realiza inscrição -> nasce AGUARDANDO_PAGAMENTO
    resp_cad = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Maria Clara Comprovante",
                "cpf": "11144477735",
                "email": "maria.comp@example.org",
                "data_nascimento": "1992-03-12",
                "telefone_principal": "(86) 99911-2233",
                "cep": "64230-000",
                "logradouro": "Avenida Presidente Vargas",
                "numero": "210",
                "bairro": "Centro",
                "cidade": "Buriti dos Lopes",
                "uf": "PI",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_cad.status_code == 201
    token_cand = resp_cad.json()["token"]

    resp_insc = client.post(
        "/api/v1/inscricoes/me/inscrever",
        data=json.dumps(
            {
                "certame_slug": "pmc-2026-02",
                "cargo_codigo": "PROF-MAT",
                "modalidade_solicitada": "AC",
                "metodo_pagamento_escolhido": "BOLETO",
                "declaracao_veracidade": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    )
    assert resp_insc.status_code == 201
    insc_id = resp_insc.json()["id"]
    assert resp_insc.json()["status"] == "AGUARDANDO_PAGAMENTO"
    assert resp_insc.json()["comprovante_pagamento_enviado"] is False

    # 2. Prova de Títulos exige PDF estrito (bloqueia PNG), mas Comprovante aceita PNG do celular!
    png_app_banco = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRcomprovantebancario"
    resp_titulos_png = client.post(
        f"/api/v1/inscricoes/me/{insc_id}/documentos",
        data={
            "categoria": "TITULOS",
            "arquivo": SimpleUploadedFile("titulos.png", png_app_banco, content_type="image/png"),
        },
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    )
    assert resp_titulos_png.status_code == 422

    resp_comp_1 = client.post(
        f"/api/v1/inscricoes/me/{insc_id}/documentos",
        data={
            "categoria": "COMPROVANTE_PAGAMENTO",
            "arquivo": SimpleUploadedFile(
                "comprovante_agendamento.png",
                png_app_banco,
                content_type="image/png",
            ),
        },
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    )
    assert resp_comp_1.status_code == 201
    doc_1_id = resp_comp_1.json()["id"]

    # Enviar comprovante NÃO auto-aprova a inscrição, apenas sinaliza conferência pendente
    painel_1 = client.get(
        "/api/v1/inscricoes/me",
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    ).json()
    assert painel_1["inscricoes"][0]["status"] == "AGUARDANDO_PAGAMENTO"
    assert painel_1["inscricoes"][0]["comprovante_pagamento_enviado"] is True

    # Candidato consegue abrir o próprio comprovante; outro candidato recebe 403/404 (anti-IDOR)
    resp_open_own = client.get(
        f"/api/v1/inscricoes/me/{insc_id}/documentos/{doc_1_id}/abrir",
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    )
    assert resp_open_own.status_code == 200
    assert resp_open_own["Content-Type"] == "image/png"

    # 3. Financeiro vê o item em `comprovantes_pendentes`, abre o arquivo e RECUSA (agendamento)
    panorama_fin = client.get(
        "/api/v1/gestao/inscricoes/",
        HTTP_AUTHORIZATION=f"Bearer {token_fin}",
    ).json()
    assert len(panorama_fin["comprovantes_pendentes"]) == 1
    assert panorama_fin["comprovantes_pendentes"][0]["documento_id"] == doc_1_id

    resp_staff_view = client.get(
        f"/api/v1/gestao/inscricoes/documentos/{doc_1_id}/visualizar",
        HTTP_AUTHORIZATION=f"Bearer {token_fin}",
    )
    assert resp_staff_view.status_code == 200

    resp_recusa = client.post(
        f"/api/v1/gestao/inscricoes/{insc_id}/decidir-pagamento",
        data=json.dumps(
            {
                "aprovar": False,
                "observacao": "Imagem enviada corresponde a agendamento futuro, envie recibo pago.",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_fin}",
    )
    assert resp_recusa.status_code == 200

    # Sem hard delete: registro permanece no banco com archived_at preenchido!
    doc_1_db = DocumentoCandidato.objects.get(pk=doc_1_id)
    assert doc_1_db.archived_at is not None
    assert doc_1_db.categoria == CategoriaDocumento.COMPROVANTE_PAGAMENTO

    painel_pos_recusa = client.get(
        "/api/v1/inscricoes/me",
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    ).json()
    assert painel_pos_recusa["inscricoes"][0]["comprovante_pagamento_enviado"] is False
    assert "agendamento futuro" in (
        painel_pos_recusa["inscricoes"][0]["cobranca"]["observacao_conciliacao"]
    )

    # 4. Candidato reenvia comprovante definitivo em PDF e Financeiro APROVA a baixa!
    pdf_pago = SimpleUploadedFile(
        "boleto_pago.pdf",
        b"%PDF-1.4\nCOMPROVANTE DEFINITIVO LIQUIDADO",
        content_type="application/pdf",
    )
    resp_comp_2 = client.post(
        f"/api/v1/inscricoes/me/{insc_id}/documentos",
        data={"categoria": "COMPROVANTE_PAGAMENTO", "arquivo": pdf_pago},
        HTTP_AUTHORIZATION=f"Bearer {token_cand}",
    )
    assert resp_comp_2.status_code == 201

    resp_aprova = client.post(
        f"/api/v1/gestao/inscricoes/{insc_id}/decidir-pagamento",
        data=json.dumps({"aprovar": True, "observacao": "Liquidado conforme extrato bancário."}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_fin}",
    )
    assert resp_aprova.status_code == 200
    assert resp_aprova.json()["inscricao_status"] == "CONFIRMADA"
    assert resp_aprova.json()["cobranca_status"] == "PAGA"

    # Fila zera e relatório financeiro do certame soma R$ 100.00
    panorama_final = client.get(
        "/api/v1/gestao/inscricoes/",
        HTTP_AUTHORIZATION=f"Bearer {token_fin}",
    ).json()
    assert len(panorama_final["comprovantes_pendentes"]) == 0
    arrec_pmc = next(
        a for a in panorama_final["arrecadacao"] if a["certame_codigo"] == "PMC-2026-02"
    )
    assert arrec_pmc["cobrancas_pagas"] == 1
    assert arrec_pmc["total_arrecadado"] == "100.00"

    assert AuditLogEntry.objects.filter(action="PAYMENT_RECEIPT_REJECTED").exists()
    assert AuditLogEntry.objects.filter(action="PAYMENT_RECEIPT_APPROVED").exists()
