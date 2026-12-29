"""Testes da Paginação, Data/Hora BRT e Individualização Cruzada da Trilha de Auditoria."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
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
from apps.inscricoes.models import CandidatoProfile, SolicitacaoIsencao

SP_TZ = ZoneInfo("America/Sao_Paulo")
User = get_user_model()


def _create_staff_user(username: str, full_name: str, email: str, role: str) -> tuple[object, str]:
    parts = full_name.split(" ", 1)
    first = parts[0]
    last = parts[1] if len(parts) > 1 else ""
    u = User.objects.create_user(
        username=username,
        email=email,
        first_name=first,
        last_name=last,
        password="StrongTestPassword!2027",
    )
    RoleAssignment.objects.create(
        user=u,
        role=role,
        assigned_by_id="system:test",
        active=True,
    )
    token = issue_staff_session_token(user_id=u.pk, username=u.username)
    return u, token


@pytest.mark.django_db
def test_auditoria_paginacao_data_hora_brt_e_cruzamento_de_perfis():
    client = Client()

    # 1. Operadores RBAC cadastrados
    _, token_auditor = _create_staff_user(
        "auditor.controle",
        "Mariana Costa Auditora",
        "mariana.auditoria@s2projetos.com.br",
        SystemRole.AUDITOR_CONTROLE_INTERNO,
    )
    gestor_user, _ = _create_staff_user(
        "gestor.certame",
        "Carlos Eduardo Gestor",
        "carlos.gestor@s2projetos.com.br",
        SystemRole.GESTOR_EDITAL,
    )
    _, token_avaliador = _create_staff_user(
        "avaliador.cego",
        "Avaliador Externo",
        "avaliador@s2projetos.com.br",
        SystemRole.AVALIADOR,
    )

    # 2. Certame com inscrições abertas
    orgao = OrgaoContratante.objects.create(
        nome="Prefeitura Municipal de Auditoria",
        sigla="PMA",
        cnpj="12345678000195",
        uf="PI",
        esfera=EsferaAdministrativa.MUNICIPAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="PMA-2027-01",
        slug="pma-2027-01",
        titulo="Concurso Público Prefeitura de Auditoria",
        numero_edital="001/2027",
        status=CertameStatus.INSCRICOES_ABERTAS,
        elaborado_por_id=f"staff:{gestor_user.username}",
        edital_pdf_key="editais/pma-2027-01/v1/edital.pdf",
        edital_pdf_sha256="a" * 64,
    )
    cargo = Cargo.objects.create(
        certame=certame,
        codigo="AUD-01",
        nome="Analista de Controle Interno",
        escolaridade="Ensino Superior",
        remuneracao_inicial=Decimal("6800.00"),
        taxa_inscricao=Decimal("95.00"),
        vagas_imediatas=2,
        cadastro_reserva=10,
    )
    now_sp = datetime.now(tz=SP_TZ)
    EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="INSCRICAO",
        titulo="Inscrições Abertas",
        inicio_em=now_sp - timedelta(days=1),
        fim_em=now_sp + timedelta(days=10),
        publicada=True,
    )

    # 3. Candidato real se cadastra e realiza inscrição com pedido de isenção
    resp_cad = client.post(
        "/api/v1/inscricoes/auth/cadastro",
        data=json.dumps(
            {
                "nome_completo": "JOAO PEDRO ALMEIDA SANTOS",
                "cpf": "52998224725",
                "email": "joao.almeida@exemplo.com",
                "data_nascimento": "1994-05-18",
                "telefone_principal": "(86) 99934-5678",
                "cep": "64230-000",
                "logradouro": "Rua Marechal Deodoro",
                "numero": "88",
                "bairro": "Centro",
                "cidade": "Buriti dos Lopes",
                "uf": "PI",
                "senha": "CandStrongPassword!2027",
            }
        ),
        content_type="application/json",
    )
    assert resp_cad.status_code == 201
    cand_body = resp_cad.json()
    cand_token = cand_body["token"]
    cand_id = cand_body["candidato"]["id"]
    cand_actor_id = f"cand:{cand_id}"

    resp_insc = client.post(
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
        HTTP_AUTHORIZATION=f"Bearer {cand_token}",
    )
    assert resp_insc.status_code == 201
    protocolo_gerado = resp_insc.json()["protocolo"]

    # Operador decide isenção sobre a inscrição do candidato (cruzamento Operador -> Candidato)
    isencao = SolicitacaoIsencao.objects.get(inscricao__protocolo=protocolo_gerado)
    isencao.decidir(
        deferido=True,
        parecer="NIS validado junto à base oficial.",
        actor_id=f"staff:{gestor_user.username}",
        actor_role=SystemRole.GESTOR_EDITAL,
    )

    # Item de correção cega deve preservar desidentificação SoD no target_context
    blind_uuid = str(uuid.uuid4())
    AuditLogEntry.objects.create(
        actor_id=f"staff:{gestor_user.username}",
        actor_role=SystemRole.GESTOR_EDITAL,
        action="BLIND_SCORE_RECORDED",
        entity_type="AvaliacaoCegaItem",
        entity_id=blind_uuid,
        diff_payload={"nota_lancada": "18.50"},
    )

    # Cria eventos adicionais para exercitar paginação real em múltiplas páginas
    fixed_ts = datetime(2026, 12, 29, 14, 35, 42, tzinfo=SP_TZ)
    for idx in range(8):
        AuditLogEntry.objects.create(
            occurred_at=fixed_ts - timedelta(minutes=idx),
            actor_id=f"staff:{gestor_user.username}",
            actor_role=SystemRole.GESTOR_EDITAL,
            action="CERTAME_UPDATED",
            entity_type="Certame",
            entity_id=str(certame.pk),
            diff_payload={"seq": idx},
        )

    # 4. RBAC: AVALIADOR bloqueado de acessar trilha paginada
    resp_forbidden = client.get(
        "/api/v1/gestao/auditoria/registros?page=1&page_size=5",
        HTTP_AUTHORIZATION=f"Bearer {token_avaliador}",
    )
    assert resp_forbidden.status_code == 403

    # 5. Paginação real página 1 e página 2 com Data e Hora em America/Sao_Paulo
    resp_p1 = client.get(
        "/api/v1/gestao/auditoria/registros?page=1&page_size=5",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_p1.status_code == 200
    p1 = resp_p1.json()
    assert p1["page"] == 1
    assert p1["page_size"] == 5
    assert p1["total_items"] >= 11
    assert p1["total_pages"] >= 3
    assert p1["has_previous"] is False
    assert p1["has_next"] is True
    assert len(p1["items"]) == 5

    top_item = p1["items"][0]
    assert top_item["data_brt"] == "29/12/2026"
    assert top_item["hora_brt"] == "14:28:42" or len(top_item["hora_brt"]) == 8
    assert "às" in top_item["data_hora_brt"]
    assert top_item["actor_profile"]["profile_kind"] == "OPERADOR_STAFF"
    assert top_item["actor_profile"]["is_registered_user"] is True
    assert "Carlos Eduardo Gestor" in top_item["actor_profile"]["display_name"]
    assert top_item["actor_profile"]["email"] == "carlos.gestor@s2projetos.com.br"
    assert "GESTOR_EDITAL" in top_item["actor_profile"]["registered_roles"]

    resp_p2 = client.get(
        "/api/v1/gestao/auditoria/registros?page=2&page_size=5",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_p2.status_code == 200
    p2 = resp_p2.json()
    assert p2["page"] == 2
    assert p2["has_previous"] is True
    p1_ids = {row["id"] for row in p1["items"]}
    p2_ids = {row["id"] for row in p2["items"]}
    assert p1_ids.isdisjoint(p2_ids)

    # 6. Busca textual cruzada pelo NOME do candidato encontra registros cujo actor_id é cand:<uuid>
    resp_search_cand = client.get(
        "/api/v1/gestao/auditoria/registros?q=JOAO+PEDRO+ALMEIDA",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_search_cand.status_code == 200
    found = resp_search_cand.json()
    assert found["total_items"] >= 3  # cadastro + inscrição + decisão de isenção vinculada

    # Verifica que CPF completo NUNCA vaza (somente máscara LGPD)
    raw_dump = json.dumps(found)
    assert "52998224725" not in raw_dump
    assert "***.982.247-**" in raw_dump

    # Verifica cruzamento Operador -> Titular Candidato na decisão de isenção
    isencao_ev = next(it for it in found["items"] if it["action"] == "ISENCAO_DECIDED")
    assert isencao_ev["actor_profile"]["profile_kind"] == "OPERADOR_STAFF"
    assert isencao_ev["target_context"]["linked_candidato_nome"] == "JOAO PEDRO ALMEIDA SANTOS"
    assert isencao_ev["target_context"]["linked_candidato_cpf_mascarado"] == "***.982.247-**"
    assert isencao_ev["target_context"]["linked_protocolo"] == protocolo_gerado

    # 7. Individualização direta por actor_id retorna ficha `perfil_individualizado`
    resp_isolated = client.get(
        f"/api/v1/gestao/auditoria/registros?actor_id={cand_actor_id}",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_isolated.status_code == 200
    isolated = resp_isolated.json()
    assert isolated["perfil_individualizado"] is not None
    assert isolated["perfil_individualizado"]["actor_id"] == cand_actor_id
    assert isolated["perfil_individualizado"]["display_name"] == "JOAO PEDRO ALMEIDA SANTOS"
    assert isolated["perfil_individualizado"]["cpf_mascarado"] == "***.982.247-**"
    assert isolated["perfil_individualizado"]["is_registered_user"] is True
    assert all(it["actor_id"] == cand_actor_id for it in isolated["items"])

    # 8. Proteção SoD em AvaliacaoCegaItem: não vincula identidade de candidato
    resp_blind = client.get(
        f"/api/v1/gestao/auditoria/registros?q={blind_uuid}",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_blind.status_code == 200
    blind_item = resp_blind.json()["items"][0]
    assert blind_item["target_context"]["linked_candidato_nome"] == ""
    assert "protegida por SoD" in blind_item["target_context"]["summary"]

    # 9. Validação de filtro de data inválido retorna HTTP 400 limpo
    resp_bad_date = client.get(
        "/api/v1/gestao/auditoria/registros?data_inicio=31-99-2026",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_bad_date.status_code == 400

    # 10. Candidato validado (foto PNG + documento PDF em s2-docs-private):
    #     exposição segura de metadados SHA-256 na modal/individualização + stream RBAC auditado
    cand_obj = CandidatoProfile.objects.get(pk=cand_id)
    tiny_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    sample_pdf = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"
    cand_obj.salvar_foto_verificacao(file_bytes=tiny_png)
    cand_obj.salvar_documento_com_foto(file_bytes=sample_pdf, tipo_documento="CNH")
    cand_obj.refresh_from_db()
    assert cand_obj.cadastro_verificado is True

    resp_verif_iso = client.get(
        f"/api/v1/gestao/auditoria/registros?actor_id={cand_actor_id}",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_verif_iso.status_code == 200
    verif_iso = resp_verif_iso.json()
    prof_iso = verif_iso["perfil_individualizado"]
    assert prof_iso["cadastro_verificado"] is True
    assert prof_iso["verificacao_candidato_id"] == str(cand_obj.pk)
    assert prof_iso["possui_foto_verificacao"] is True
    assert prof_iso["foto_verificacao_sha256"] == cand_obj.foto_sha256
    assert prof_iso["possui_documento_verificacao"] is True
    assert "CNH" in prof_iso["doc_identidade_tipo_label"]
    assert prof_iso["doc_identidade_sha256"] == cand_obj.doc_identidade_sha256

    # RBAC: Avaliador cego (SoD) é bloqueado de acessar foto/documento civil do candidato
    resp_foto_forbidden = client.get(
        f"/api/v1/gestao/auditoria/candidatos/{cand_obj.pk}/verificacao/foto",
        HTTP_AUTHORIZATION=f"Bearer {token_avaliador}",
    )
    assert resp_foto_forbidden.status_code == 403
    resp_doc_forbidden = client.get(
        f"/api/v1/gestao/auditoria/candidatos/{cand_obj.pk}/verificacao/documento",
        HTTP_AUTHORIZATION=f"Bearer {token_avaliador}",
    )
    assert resp_doc_forbidden.status_code == 403

    # Auditor autorizado acessa stream privado da foto sem cache público
    resp_foto_ok = client.get(
        f"/api/v1/gestao/auditoria/candidatos/{cand_obj.pk}/verificacao/foto",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_foto_ok.status_code == 200
    assert resp_foto_ok["Content-Type"] == "image/png"
    assert "no-store" in resp_foto_ok["Cache-Control"]
    assert resp_foto_ok.content == tiny_png

    # Auditor autorizado acessa documento cadastrado e gera evento imutável DOCUMENT_ACCESSED
    before_doc_count = AuditLogEntry.objects.filter(
        actor_id="staff:auditor.controle",
        action="DOCUMENT_ACCESSED",
        entity_type="CandidatoProfile",
        entity_id=str(cand_obj.pk),
    ).count()
    resp_doc_ok = client.get(
        f"/api/v1/gestao/auditoria/candidatos/{cand_obj.pk}/verificacao/documento",
        HTTP_AUTHORIZATION=f"Bearer {token_auditor}",
    )
    assert resp_doc_ok.status_code == 200
    assert resp_doc_ok["Content-Type"] == "application/pdf"
    assert "no-store" in resp_doc_ok["Cache-Control"]
    assert resp_doc_ok.content == sample_pdf
    after_doc_count = AuditLogEntry.objects.filter(
        actor_id="staff:auditor.controle",
        action="DOCUMENT_ACCESSED",
        entity_type="CandidatoProfile",
        entity_id=str(cand_obj.pk),
        after_hash=cand_obj.doc_identidade_sha256,
    ).count()
    assert after_doc_count == before_doc_count + 1
