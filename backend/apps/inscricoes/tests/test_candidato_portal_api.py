"""Testes de API do Portal do Candidato: cadastro, login, sessão assinada, inscrição e anti-IDOR."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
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
from apps.inscricoes.auth import issue_candidate_session_token
from apps.inscricoes.models import CandidatoProfile

SP_TZ = ZoneInfo("America/Sao_Paulo")

VALID_CONTACT_ADDRESS = {
    "telefone_principal": "(86) 99912-3456",
    "telefone_secundario": "(86) 3322-4455",
    "cep": "64230-000",
    "logradouro": "Rua Sete de Setembro",
    "numero": "145",
    "complemento": "Centro Administrativo",
    "bairro": "Centro",
    "cidade": "Buriti dos Lopes",
    "uf": "PI",
}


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
                **VALID_CONTACT_ADDRESS,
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
                **VALID_CONTACT_ADDRESS,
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
                **VALID_CONTACT_ADDRESS,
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


@pytest.mark.django_db
def test_candidate_verification_photo_id_document_and_birth_date_enforcement():
    client = Client()

    # 1. Valida obrigatoriedade e idade mínima na data de nascimento
    resp_underage = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Jovem Teste Idade",
                "cpf": "39053344705",
                "email": "jovem@example.org",
                "data_nascimento": "2020-05-01",
                **VALID_CONTACT_ADDRESS,
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_underage.status_code == 422

    # 2. Cadastro válido inicia com cadastro_verificado == False
    resp_ok = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Antonio Felipe Exemplo",
                "cpf": "39053344705",
                "email": "antonio.verif@example.org",
                "data_nascimento": "1990-07-15",
                **VALID_CONTACT_ADDRESS,
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_ok.status_code == 201
    token = resp_ok.json()["token"]
    assert resp_ok.json()["candidato"]["cadastro_verificado"] is False

    # 3. Foto de perfil rejeita PDF (exige PNG ou JPEG) e aceita PNG autêntico
    fake_pdf = SimpleUploadedFile("doc.pdf", b"%PDF-1.4\nconteudo", content_type="application/pdf")
    resp_bad_photo = client.post(
        "/api/v1/inscricoes/me/verificacao/foto",
        data={"arquivo": fake_pdf},
        HTTP_AUTHORIZATION=f"Bearer {token}",
    )
    assert resp_bad_photo.status_code == 422

    valid_png = SimpleUploadedFile(
        "foto3x4.png",
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfakeimagebytes",
        content_type="image/png",
    )
    resp_photo = client.post(
        "/api/v1/inscricoes/me/verificacao/foto",
        data={"arquivo": valid_png},
        HTTP_AUTHORIZATION=f"Bearer {token}",
    )
    assert resp_photo.status_code == 200
    assert resp_photo.json()["possui_foto"] is True
    assert resp_photo.json()["cadastro_verificado"] is False

    # 4. Stream privado da foto retorna 200 image/png com no-store
    resp_get_photo = client.get(
        "/api/v1/inscricoes/me/verificacao/foto",
        HTTP_AUTHORIZATION=f"Bearer {token}",
    )
    assert resp_get_photo.status_code == 200
    assert resp_get_photo["Content-Type"] == "image/png"
    assert "no-store" in resp_get_photo["Cache-Control"]

    # 5. Upload do documento oficial com foto ativa automaticamente `cadastro_verificado = True`
    id_pdf = SimpleUploadedFile(
        "rg_frente_verso.pdf",
        b"%PDF-1.4\nRG OFICIAL COM FOTO",
        content_type="application/pdf",
    )
    resp_doc = client.post(
        "/api/v1/inscricoes/me/verificacao/documento",
        data={"tipo_documento": "RG_CIN", "arquivo": id_pdf},
        HTTP_AUTHORIZATION=f"Bearer {token}",
    )
    assert resp_doc.status_code == 200
    perfil_verificado = resp_doc.json()
    assert perfil_verificado["possui_documento_foto"] is True
    assert perfil_verificado["doc_identidade_tipo"] == "RG_CIN"
    assert perfil_verificado["cadastro_verificado"] is True
    assert perfil_verificado["verificado_em"] != ""

    # 6. Remoção confirmada desativa o selo e grava auditoria
    resp_del = client.delete(
        "/api/v1/inscricoes/me/verificacao/foto",
        HTTP_AUTHORIZATION=f"Bearer {token}",
    )
    assert resp_del.status_code == 200
    assert resp_del.json()["possui_foto"] is False
    assert resp_del.json()["cadastro_verificado"] is False
    assert AuditLogEntry.objects.filter(action="CANDIDATE_PROFILE_PHOTO_UPLOADED").exists()
    assert AuditLogEntry.objects.filter(action="CANDIDATE_ID_DOCUMENT_UPLOADED").exists()
    assert AuditLogEntry.objects.filter(action="CANDIDATE_VERIFICATION_ITEM_REMOVED").exists()


@pytest.mark.django_db
def test_candidate_mandatory_contact_address_masks_lgpd_encryption_and_legacy_gate(
    certame_aberto_api,
):
    certame, cargo = certame_aberto_api
    client = Client()

    # 1. Novo cadastro SEM telefone ou endereço é estritamente rejeitado (HTTP 422)
    resp_sem_contato = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Candidato Sem Endereco",
                "cpf": "52998224725",
                "email": "sem.endereco@example.org",
                "data_nascimento": "1993-02-10",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_sem_contato.status_code == 422

    # 2. Novo cadastro com máscara de celular inválida (sequência repetida) ou CEP inválido falha
    bad_phone = {**VALID_CONTACT_ADDRESS, "telefone_principal": "(86) 99999-9999"}
    resp_bad_phone = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Candidato Telefone Invalido",
                "cpf": "52998224725",
                "email": "tel.invalido@example.org",
                "data_nascimento": "1993-02-10",
                **bad_phone,
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_bad_phone.status_code == 422

    # 3. Novo cadastro completo criptografa rua/CEP/telefone com Fernet e não vaza PII na trilha
    resp_full = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "Fernanda Oliveira Mendes",
                "cpf": "52998224725",
                "email": "fernanda.lgpd@example.org",
                "data_nascimento": "1993-02-10",
                **VALID_CONTACT_ADDRESS,
                "numero": "sn",
                "senha": "SenhaForte@2026",
            }
        ),
        content_type="application/json",
    )
    assert resp_full.status_code == 201
    cand_out = resp_full.json()["candidato"]
    assert cand_out["cadastro_contato_endereco_completo"] is True
    assert cand_out["telefone_principal"] == "(86) 99912-3456"
    assert cand_out["cep"] == "64230-000"
    assert cand_out["numero"] == "S/N"
    assert cand_out["cidade"] == "BURITI DOS LOPES"
    assert cand_out["uf"] == "PI"

    db_cand = CandidatoProfile.objects.get(pk=cand_out["id"])
    assert "999123456" not in db_cand.telefone_principal_encrypted
    assert "SETE DE SETEMBRO" not in db_cand.endereco_logradouro_encrypted
    assert "64230000" not in db_cand.cep_encrypted

    reg_audit = AuditLogEntry.objects.filter(
        action="CANDIDATE_ACCOUNT_REGISTERED",
        entity_id=str(db_cand.pk),
    ).latest("id")
    raw_audit_payload = json.dumps(reg_audit.diff_payload)
    assert "999123456" not in raw_audit_payload
    assert "SETE DE SETEMBRO" not in raw_audit_payload

    # 4. Candidato legado já logado sem endereço/contato é forçado a preencher antes de se inscrever
    user_model = get_user_model()
    legacy_user = user_model.objects.create_user(
        username="cand_legacy_roberto",
        email="roberto.legado@example.org",
        password="SenhaForte@2026",
    )
    legacy_cand = CandidatoProfile.criar_com_cpf(
        user=legacy_user,
        nome_completo="Roberto Legado Sem Endereco",
        cpf="11144477735",
        email="roberto.legado@example.org",
        data_nascimento=datetime(1989, 6, 20).date(),
    )
    assert legacy_cand.cadastro_contato_endereco_completo is False
    legacy_token = issue_candidate_session_token(legacy_cand)

    resp_insc_blocked = client.post(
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
        HTTP_AUTHORIZATION=f"Bearer {legacy_token}",
    )
    assert resp_insc_blocked.status_code == 422

    # Completa endereço e contato via PUT /me/contato-endereco -> libera inscrição e audita
    resp_update = client.put(
        "/api/v1/inscricoes/me/contato-endereco",
        data=json.dumps(VALID_CONTACT_ADDRESS),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {legacy_token}",
    )
    assert resp_update.status_code == 200
    assert resp_update.json()["cadastro_contato_endereco_completo"] is True
    assert AuditLogEntry.objects.filter(
        action="CANDIDATE_CONTACT_ADDRESS_UPDATED",
        entity_id=str(legacy_cand.pk),
    ).exists()

    resp_insc_unlocked = client.post(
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
        HTTP_AUTHORIZATION=f"Bearer {legacy_token}",
    )
    assert resp_insc_unlocked.status_code == 201

    # 5. Anonimização pós-retenção legal limpa integralmente contato e endereço
    db_cand.anonimizar_pos_retencao_legal(
        actor_id="staff:dpo",
        actor_role="AUDITOR_CONTROLE_INTERNO",
    )
    db_cand.refresh_from_db()
    assert db_cand.cadastro_contato_endereco_completo is False
    assert db_cand.telefone_principal_encrypted == ""
    assert db_cand.endereco_logradouro_encrypted == ""
    assert db_cand.endereco_cidade == ""
    assert db_cand.endereco_uf == ""
