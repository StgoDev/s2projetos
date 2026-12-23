"""Testes determinísticos: inscrições, magic-bytes/IDOR, webhooks idempotentes e recursos."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.exceptions import PermissionDenied, ValidationError

from apps.accounts.models import SystemRole
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    Cargo,
    Certame,
    EsferaAdministrativa,
    EtapaCronograma,
    ModalidadeVaga,
    OrgaoContratante,
)
from apps.financeiro.models import (
    Cobranca,
    MetodoPagamento,
    StatusCobranca,
    compute_webhook_hmac,
    consolidar_arrecadacao_certame,
    processar_webhook_pagamento,
    serialize_webhook_payload,
)
from apps.inscricoes.models import (
    CandidatoProfile,
    CategoriaDocumento,
    DocumentoCandidato,
    Inscricao,
    InscricaoStatus,
)
from apps.inscricoes.tasks import emitir_cci_inscricao_task
from apps.recursos.models import FaseRecurso, RecursoAdministrativo, StatusRecurso

SP_TZ = ZoneInfo("America/Sao_Paulo")


@pytest.fixture
def cenario_inscricao(db):
    orgao = OrgaoContratante.objects.create(
        nome="Instituto Federal Exemplo",
        sigla="IF-EX",
        cnpj="11222333000181",
        uf="SP",
        esfera=EsferaAdministrativa.FEDERAL,
    )
    certame = Certame.objects.create(
        orgao=orgao,
        codigo="IF-2026-01",
        slug="if-2026-01",
        titulo="Concurso Público IF 2026",
        numero_edital="01/2026",
        elaborado_por_id="user:gestor_01",
        edital_pdf_key="editais/if-2026-01/v1/edital.pdf",
        edital_pdf_sha256="a" * 64,
    )
    cargo = Cargo.objects.create(
        certame=certame,
        codigo="ENG-01",
        nome="Engenheiro de Software",
        escolaridade="Superior",
        remuneracao_inicial=Decimal("9500.00"),
        taxa_inscricao=Decimal("120.00"),
        vagas_imediatas=5,
    )
    inicio = datetime(2026, 12, 1, 9, 0, 0, tzinfo=SP_TZ)
    fim = datetime(2026, 12, 31, 23, 59, 59, tzinfo=SP_TZ)
    janela_insc = EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="INSCRICAO",
        titulo="Inscrições",
        inicio_em=inicio,
        fim_em=fim,
        publicada=True,
    )
    cand_a = CandidatoProfile.criar_com_cpf(
        nome_completo="Maria Candidata A",
        cpf="52998224725",
        email="maria.a@example.org",
        data_nascimento=date(1992, 5, 10),
        dados_medicos="CID H54.0",
    )
    cand_b = CandidatoProfile.criar_com_cpf(
        nome_completo="João Candidato B",
        cpf="11144477735",
        email="joao.b@example.org",
        data_nascimento=date(1990, 8, 20),
    )
    return certame, cargo, janela_insc, cand_a, cand_b


@pytest.mark.django_db
def test_lgpd_encryption_magic_bytes_and_anti_idor_guard(cenario_inscricao):
    certame, cargo, janela_insc, cand_a, cand_b = cenario_inscricao

    # CPF não fica em texto claro; apenas papéis autorizados descriptografam
    assert cand_a.cpf_mascarado == "***.982.247-**"
    assert "52998224725" not in cand_a.cpf_encrypted
    with pytest.raises(PermissionDenied):
        cand_a.revelar_cpf_autorizado(actor_role=SystemRole.AVALIADOR)
    assert cand_a.revelar_cpf_autorizado(actor_role=SystemRole.RH_ORGAO) == "52998224725"

    # Bloqueia inscrição 1ms após fechamento da janela
    with pytest.raises(ValidationError):
        Inscricao.realizar_inscricao(
            certame=certame,
            cargo=cargo,
            candidato=cand_a,
            actor_id=f"cand:{cand_a.pk}",
            now_override=janela_insc.fim_em + timedelta(milliseconds=1),
        )

    insc_a = Inscricao.realizar_inscricao(
        certame=certame,
        cargo=cargo,
        candidato=cand_a,
        modalidade_solicitada=ModalidadeVaga.PCD,
        actor_id=f"cand:{cand_a.pk}",
        now_override=janela_insc.inicio_em + timedelta(hours=2),
    )

    # Bloqueia executável disfarçado e PDF com JavaScript embutido
    with pytest.raises(ValidationError):
        DocumentoCandidato.armazenar_upload_privado(
            inscricao=insc_a,
            categoria=CategoriaDocumento.LAUDO_MEDICO_PCD,
            file_bytes=b"MZ\x90\x00fake-exe",
            actor_id=f"cand:{cand_a.pk}",
            persist_to_storage=False,
        )
    with pytest.raises(ValidationError):
        DocumentoCandidato.armazenar_upload_privado(
            inscricao=insc_a,
            categoria=CategoriaDocumento.LAUDO_MEDICO_PCD,
            file_bytes=b"%PDF-1.7 /OpenAction << /JS (app.alert(1)) >>",
            actor_id=f"cand:{cand_a.pk}",
            persist_to_storage=False,
        )

    doc_pcd = DocumentoCandidato.armazenar_upload_privado(
        inscricao=insc_a,
        categoria=CategoriaDocumento.LAUDO_MEDICO_PCD,
        file_bytes=b"%PDF-1.7\nlaudo autentico sem script\n%%EOF",
        actor_id=f"cand:{cand_a.pk}",
        persist_to_storage=False,
    )
    assert "52998224725" not in doc_pcd.storage_key
    assert doc_pcd.eh_dado_sensivel is True

    # Anti-IDOR: Candidato B bloqueado ao tentar gerar presigned URL do laudo de Candidato A
    with pytest.raises(PermissionDenied):
        doc_pcd.gerar_url_acesso_auditado(
            actor_id=f"cand:{cand_b.pk}",
            actor_role=SystemRole.CANDIDATO,
            actor_candidato_id=cand_b.pk,
        )

    # Avaliador cego bloqueado ao tentar ler laudo médico PcD (Segregação de Funções LGPD)
    with pytest.raises(PermissionDenied):
        doc_pcd.gerar_url_acesso_auditado(
            actor_id="user:avaliador_01",
            actor_role=SystemRole.AVALIADOR,
        )

    # Perícia PcD autorizada gera acesso e grava AuditLogEntry DOCUMENT_ACCESSED
    with patch(
        "apps.inscricoes.models.default_storage.url",
        return_value="https://signed/url?ttl=120",
    ):
        signed_url = doc_pcd.gerar_url_acesso_auditado(
            actor_id="user:perito_pcd_01",
            actor_role=SystemRole.PERICIA_PCD,
        )
    assert "signed/url" in signed_url
    assert AuditLogEntry.objects.filter(
        entity_id=str(doc_pcd.pk),
        action="DOCUMENT_ACCESSED",
    ).exists()


@pytest.mark.django_db
def test_idempotent_payment_webhook_and_celery_cci(cenario_inscricao):
    certame, cargo, janela_insc, cand_a, _cand_b = cenario_inscricao
    insc = Inscricao.realizar_inscricao(
        certame=certame,
        cargo=cargo,
        candidato=cand_a,
        actor_id=f"cand:{cand_a.pk}",
        now_override=janela_insc.inicio_em + timedelta(minutes=10),
    )
    cobranca = Cobranca.objects.create(
        inscricao=insc,
        nosso_numero="NN-2026-00001",
        txid_pix="TXID99887766",
        metodo=MetodoPagamento.PIX,
        valor_nominal=Decimal("120.00"),
        vencimento_em=janela_insc.fim_em,
    )

    body = serialize_webhook_payload(
        {
            "provedor": "pagtesouro",
            "evento_id": "evt-001",
            "nosso_numero": "NN-2026-00001",
            "valor_pago": "120.00",
        }
    )

    # Rejeita assinatura HMAC inválida
    with pytest.raises(PermissionDenied):
        processar_webhook_pagamento(
            provedor="pagtesouro",
            evento_id="evt-001",
            nosso_numero="NN-2026-00001",
            valor_pago=Decimal("120.00"),
            raw_body=body,
            received_signature="assinatura-falsa",
        )

    valid_sig = compute_webhook_hmac(body)
    res1 = processar_webhook_pagamento(
        provedor="pagtesouro",
        evento_id="evt-001",
        nosso_numero="NN-2026-00001",
        valor_pago=Decimal("120.00"),
        raw_body=body,
        received_signature=valid_sig,
    )
    # Reentrega duplicada do mesmo webhook é idempotente e não duplica transação/receita
    res2 = processar_webhook_pagamento(
        provedor="pagtesouro",
        evento_id="evt-001",
        nosso_numero="NN-2026-00001",
        valor_pago=Decimal("120.00"),
        raw_body=body,
        received_signature=valid_sig,
    )

    cobranca.refresh_from_db()
    insc.refresh_from_db()
    assert res1["duplicate"] is False
    assert res2["duplicate"] is True
    assert cobranca.status == StatusCobranca.PAGA
    assert insc.status == InscricaoStatus.CONFIRMADA
    assert cobranca.transacoes_gateway.count() == 1

    resumo = consolidar_arrecadacao_certame(certame.pk)
    assert resumo["total_arrecadado"] == "120.00"

    # Emissão Celery do CCI é reentrante/idempotente
    cci_1 = emitir_cci_inscricao_task(str(insc.pk))
    cci_2 = emitir_cci_inscricao_task(str(insc.pk))
    assert cci_1["status"] == "issued"
    assert cci_2["status"] == "already_issued"
    assert cci_1["cci_sha256"] == cci_2["cci_sha256"]


@pytest.mark.django_db
def test_recurso_deadline_window_and_judgment(cenario_inscricao):
    certame, cargo, janela_insc, cand_a, _cand_b = cenario_inscricao
    insc = Inscricao.realizar_inscricao(
        certame=certame,
        cargo=cargo,
        candidato=cand_a,
        actor_id=f"cand:{cand_a.pk}",
        now_override=janela_insc.inicio_em + timedelta(hours=1),
    )
    ini_rec = datetime(2027, 2, 1, 0, 0, 0, tzinfo=SP_TZ)
    fim_rec = datetime(2027, 2, 2, 23, 59, 59, tzinfo=SP_TZ)
    janela_rec = EtapaCronograma.objects.create(
        certame=certame,
        codigo_etapa="RECURSO_GABARITO",
        titulo="Recursos contra o Gabarito Preliminar",
        inicio_em=ini_rec,
        fim_em=fim_rec,
        publicada=True,
    )

    # 1ms antes da abertura -> bloqueado
    with pytest.raises(ValidationError):
        RecursoAdministrativo.interpor_recurso(
            inscricao=insc,
            etapa_janela=janela_rec,
            fase=FaseRecurso.GABARITO_PRELIMINAR,
            questao_referencia="Q01",
            fundamentacao="Argumentação técnica detalhada com bibliografia oficial.",
            actor_id=f"cand:{cand_a.pk}",
            server_now_override=ini_rec - timedelta(milliseconds=1),
        )

    rec = RecursoAdministrativo.interpor_recurso(
        inscricao=insc,
        etapa_janela=janela_rec,
        fase=FaseRecurso.GABARITO_PRELIMINAR,
        questao_referencia="Q01",
        fundamentacao="Argumentação técnica detalhada com bibliografia oficial.",
        actor_id=f"cand:{cand_a.pk}",
        server_now_override=fim_rec,
    )
    assert rec.status == StatusRecurso.PROTOCOLADO

    rec.julgar_recurso(
        decisao=StatusRecurso.DEFERIDO,
        parecer_tecnico="Questão anulada por duplicidade de resposta correta.",
        actor_id="user:banca_homologador",
    )
    assert rec.status == StatusRecurso.DEFERIDO
