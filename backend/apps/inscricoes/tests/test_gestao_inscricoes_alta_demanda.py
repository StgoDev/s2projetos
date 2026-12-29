"""Testes determinísticos de alta demanda para Gestão de Inscrições e Triagem de Isenções."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.test import Client

from apps.accounts.auth import issue_staff_session_token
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
from apps.financeiro.models import StatusCobranca
from apps.inscricoes.models import (
    CandidatoProfile,
    CategoriaDocumento,
    DocumentoCandidato,
    Inscricao,
)

SP_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()


def _gerar_cpf_valido(nove_digitos: str) -> str:
    digs = [int(c) for c in nove_digitos]
    for idx in (9, 10):
        soma = sum(digs[i] * ((idx + 1) - i) for i in range(idx))
        digs.append(((soma * 10) % 11) % 10)
    return "".join(str(d) for d in digs)


def _create_staff(username: str, role: str) -> str:
    u = User.objects.create_user(
        username=username,
        email=f"{username}@s2projetos.com.br",
        password="StaffStrongPassword!2027",
    )
    RoleAssignment.objects.create(
        user=u,
        role=role,
        assigned_by_id="system:test",
        active=True,
    )
    return issue_staff_session_token(user_id=u.pk, username=u.username)


@pytest.mark.django_db
def test_inscricoes_paginacao_ordem_data_hora_exclusao_sem_afetar_candidato_e_triagem_lote():
    client = Client()
    token_gestor = _create_staff("gestor.alta.demanda", SystemRole.GESTOR_EDITAL)

    orgao = OrgaoContratante.objects.create(
        nome="Prefeitura Municipal de Alta Demanda",
        sigla="PMAD",
        cnpj="44555666000188",
        uf="PI",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="PMAD-2027-01",
        slug="pmad-2027-01",
        titulo="Concurso Público de Alta Demanda",
        numero_edital="001/2027",
        status=CertameStatus.INSCRICOES_ABERTAS,
        elaborado_por_id="staff:gestor.alta.demanda",
        edital_pdf_key="editais/pmad-2027-01/v1/edital.pdf",
        edital_pdf_sha256="b" * 64,
    )
    cargo = Cargo.objects.create(
        certame=certame,
        codigo="ADM-01",
        nome="Agente Administrativo",
        escolaridade="Ensino Médio",
        remuneracao_inicial=Decimal("3200.00"),
        taxa_inscricao=Decimal("75.00"),
        vagas_imediatas=10,
        cadastro_reserva=50,
    )
    now_sp = datetime.now(tz=SP_TZ)
    EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="INSCRICAO",
        titulo="Período Oficial de Inscrições",
        inicio_em=now_sp - timedelta(days=1),
        fim_em=now_sp + timedelta(days=15),
        publicada=True,
    )

    # Cadastra 4 candidatos reais e realiza inscrições (3 com isenção, 1 pagante)
    cand_tokens: list[str] = []
    cand_ids: list[str] = []
    insc_ids: list[str] = []
    nomes = [
        "ANA CLARA PRIMEIRA",
        "BRUNO HENRIQUE SEGUNDO",
        "CARLA BEATRIZ TERCEIRA",
        "DIEGO MARTINS QUARTO",
    ]
    for idx, nome in enumerate(nomes):
        cpf = _gerar_cpf_valido(f"34567890{idx + 1}")
        r_cad = client.post(
            "/api/v1/inscricoes/auth/cadastro",
            data=json.dumps(
                {
                    "nome_completo": nome,
                    "cpf": cpf,
                    "email": f"cand{idx + 1}@exemplo.com",
                    "data_nascimento": "1995-04-12",
                    "telefone_principal": f"(86) 99812-340{idx + 1}",
                    "cep": "64230-000",
                    "logradouro": "Rua Principal do Municipio",
                    "numero": str(100 + idx),
                    "bairro": "Centro",
                    "cidade": "Buriti dos Lopes",
                    "uf": "PI",
                    "senha": "CandStrongPassword!2027",
                }
            ),
            content_type="application/json",
        )
        assert r_cad.status_code == 201
        c_data = r_cad.json()
        cand_tokens.append(c_data["token"])
        cand_ids.append(c_data["candidato"]["id"])

        pedir_isencao = idx < 3
        r_insc = client.post(
            "/api/v1/inscricoes/me/inscrever",
            data=json.dumps(
                {
                    "certame_slug": certame.slug,
                    "cargo_codigo": cargo.codigo,
                    "modalidade_solicitada": "AC",
                    "solicitar_isencao": pedir_isencao,
                    "hipotese_isencao": "CadÚnico Decreto 6.593/2008" if pedir_isencao else "",
                    "declaracao_veracidade": True,
                }
            ),
            content_type="application/json",
            HTTP_AUTHORIZATION=f"Bearer {c_data['token']}",
        )
        assert r_insc.status_code == 201
        insc_ids.append(r_insc.json()["id"])

    # Anexa comprovante de CadÚnico privado na 1ª inscrição e valida RBAC LGPD
    insc_1 = Inscricao.objects.get(pk=insc_ids[0])
    fake_pdf = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF"
    doc_cadunico = DocumentoCandidato.armazenar_upload_privado(
        inscricao=insc_1,
        categoria=CategoriaDocumento.ISENCAO_CADUNICO,
        file_bytes=fake_pdf,
        actor_id=f"cand:{cand_ids[0]}",
        persist_to_storage=False,
    )
    # FINANCEIRO não pode abrir documento sensível de CadÚnico, mas GESTOR_EDITAL pode validar
    with pytest.raises(PermissionDenied):
        doc_cadunico._assert_sensitive_doc_access(
            actor_role=SystemRole.FINANCEIRO,
            is_owner=False,
        )
    doc_cadunico._assert_sensitive_doc_access(
        actor_role=SystemRole.GESTOR_EDITAL,
        is_owner=False,
    )

    # 1. Paginação de Inscrições com Nº de Ordem exato e Data/Hora BRT
    r_p1 = client.get(
        "/api/v1/gestao/inscricoes/registros?page=1&page_size=2&ordenacao=ordem_asc",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_p1.status_code == 200
    p1 = r_p1.json()
    assert p1["total_items"] == 4
    assert p1["total_pages"] == 2
    assert [it["numero_ordem"] for it in p1["items"]] == [1, 2]
    assert len(p1["items"][0]["data_brt"]) == 10
    assert len(p1["items"][0]["hora_brt"]) == 8

    # Mesmo filtrando apenas o 3º candidato por nome, seu Nº de Ordem cronológico continua #3
    r_filtro = client.get(
        "/api/v1/gestao/inscricoes/registros?q=CARLA+BEATRIZ",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_filtro.status_code == 200
    f_items = r_filtro.json()["items"]
    assert len(f_items) == 1
    assert f_items[0]["numero_ordem"] == 3

    # 2. Proteção Contábil: inscrição com cobrança PAGA não pode ser excluída
    insc_4 = Inscricao.objects.get(pk=insc_ids[3])
    cob_4 = insc_4.cobrancas.first()
    cob_4.status = StatusCobranca.PAGA
    cob_4.save(update_fields=["status", "updated_at"])

    r_del_paid = client.post(
        f"/api/v1/gestao/inscricoes/{insc_4.pk}/excluir",
        data=json.dumps({"motivo": "Tentativa indevida em inscrição já paga"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_del_paid.status_code == 422

    # 3. Exclusão administrativa da 3ª inscrição NÃO afeta o cadastro do candidato e libera
    # nova inscrição regular no mesmo cargo
    r_del_ok = client.post(
        f"/api/v1/gestao/inscricoes/{insc_ids[2]}/excluir",
        data=json.dumps(
            {"motivo": "Inscrição preenchida equivocadamente, excluída a pedido da candidata."}
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_del_ok.status_code == 200
    assert AuditLogEntry.objects.filter(
        action="INSCRICAO_ARCHIVED_ADMIN",
        entity_id=insc_ids[2],
    ).exists()

    # Cadastro de usuário da candidata permanece 100% ativo e autenticado
    perfil_3 = CandidatoProfile.objects.get(pk=cand_ids[2])
    assert perfil_3.archived_at is None
    assert perfil_3.user.is_active is True
    r_me_3 = client.get(
        "/api/v1/inscricoes/me",
        HTTP_AUTHORIZATION=f"Bearer {cand_tokens[2]}",
    )
    assert r_me_3.status_code == 200
    assert r_me_3.json()["inscricoes"] == []

    # Candidata consegue realizar nova inscrição válida no mesmo cargo sem conflito de banco
    r_reinsc = client.post(
        "/api/v1/inscricoes/me/inscrever",
        data=json.dumps(
            {
                "certame_slug": certame.slug,
                "cargo_codigo": cargo.codigo,
                "modalidade_solicitada": "AC",
                "solicitar_isencao": True,
                "hipotese_isencao": "CadÚnico Decreto 6.593/2008",
                "declaracao_veracidade": True,
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {cand_tokens[2]}",
    )
    assert r_reinsc.status_code == 201

    # 4. Triagem Paginada e Julgamento em Lote de Solicitações de Isenção
    r_iso = client.get(
        "/api/v1/gestao/inscricoes/isencoes?status=PENDENTE&page=1&page_size=15",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_iso.status_code == 200
    iso_page = r_iso.json()
    assert iso_page["contadores"]["pendentes"] == 3
    assert len(iso_page["items"]) == 3
    assert iso_page["items"][0]["comprovante_doc_id"] == str(doc_cadunico.pk)
    assert len(iso_page["items"][0]["solicitado_data_brt"]) == 10

    # Deferimento em lote de 2 solicitações
    batch_ids = [iso_page["items"][0]["id"], iso_page["items"][1]["id"]]
    r_batch = client.post(
        "/api/v1/gestao/inscricoes/isencoes/decidir-lote",
        data=json.dumps(
            {
                "isencao_ids": batch_ids,
                "deferido": True,
                "parecer": "NIS e CadÚnico conferidos em lote conforme edital.",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_batch.status_code == 200
    assert r_batch.json()["processadas"] == 2
    assert AuditLogEntry.objects.filter(action="ISENCAO_BATCH_DECIDED").exists()

    # Contadores atualizados imediatamente
    r_iso_after = client.get(
        "/api/v1/gestao/inscricoes/isencoes?status=PENDENTE",
        HTTP_AUTHORIZATION=f"Bearer {token_gestor}",
    )
    assert r_iso_after.status_code == 200
    after_data = r_iso_after.json()
    assert after_data["contadores"]["pendentes"] == 1
    assert after_data["contadores"]["deferidas"] == 2
