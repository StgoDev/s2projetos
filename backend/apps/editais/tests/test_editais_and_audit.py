"""Testes determinísticos de `editais`: máquina de estados, SoD, SHA-256, janelas e hard-delete."""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.core.exceptions import PermissionDenied, ValidationError

from apps.core_audit.models import AuditLogEntry, HardDeleteForbiddenError
from apps.editais.models import (
    Certame,
    CertameStatus,
    EsferaAdministrativa,
    EtapaCronograma,
    OrgaoContratante,
    Retificacao,
)

SAO_PAULO_TZ = ZoneInfo("America/Sao_Paulo")


@pytest.fixture
def certame_rascunho(db) -> Certame:
    orgao = OrgaoContratante.objects.create(
        nome="Tribunal Regional Exemplo",
        sigla="TRE-EX",
        cnpj="12345678000195",
        uf="SP",
        esfera=EsferaAdministrativa.FEDERAL,
    )
    return Certame.objects.create(
        orgao=orgao,
        codigo="TRE-2026-01",
        slug="tre-2026-01",
        titulo="Concurso Público TRE 2026",
        numero_edital="01/2026",
        elaborado_por_id="user:gestor_01",
    )


@pytest.mark.django_db
def test_hard_delete_is_forbidden_on_certame(certame_rascunho: Certame):
    with pytest.raises(HardDeleteForbiddenError):
        certame_rascunho.delete()

    with pytest.raises(HardDeleteForbiddenError):
        Certame.objects.filter(pk=certame_rascunho.pk).delete()


@pytest.mark.django_db
def test_certame_publication_requires_sha256_and_segregation_of_duties(certame_rascunho: Certame):
    # 1. Bloqueia publicação sem SHA-256 do PDF oficial
    with pytest.raises(ValidationError):
        certame_rascunho.transition_to(
            CertameStatus.PUBLICADO,
            actor_id="user:homologador_02",
            actor_role="HOMOLOGADOR",
        )

    certame_rascunho.edital_pdf_key = "editais/tre-2026-01/v1/edital.pdf"
    certame_rascunho.edital_pdf_sha256 = "a" * 64
    certame_rascunho.save()

    # 2. Bloqueia auto-homologação pelo mesmo elaborador (violação SoD)
    with pytest.raises(PermissionDenied):
        certame_rascunho.transition_to(
            CertameStatus.PUBLICADO,
            actor_id="user:gestor_01",
            actor_role="HOMOLOGADOR",
        )

    # 3. Publica com sucesso por homologador distinto e grava trilha AuditLogEntry
    certame_rascunho.transition_to(
        CertameStatus.PUBLICADO,
        actor_id="user:homologador_02",
        actor_role="HOMOLOGADOR",
        reason="Publicação inaugural no Diário Oficial",
    )
    assert certame_rascunho.status == CertameStatus.PUBLICADO
    assert certame_rascunho.publicado_em is not None
    assert AuditLogEntry.objects.filter(
        entity_type="Certame",
        entity_id=str(certame_rascunho.pk),
        action="CERTAME_STATUS_CHANGED",
    ).exists()


@pytest.mark.django_db
def test_retificacao_increments_version_is_immutable_and_enforces_sod(certame_rascunho: Certame):
    certame_rascunho.edital_pdf_key = "editais/tre-2026-01/v1/edital.pdf"
    certame_rascunho.edital_pdf_sha256 = "1" * 64
    certame_rascunho.save()

    with pytest.raises(PermissionDenied):
        Retificacao.publicar_retificacao(
            certame=certame_rascunho,
            resumo_publico="Retificação nº 01",
            fundamentacao="Ajuste de cronograma",
            pdf_storage_key="editais/tre-2026-01/v2/retificacao-01.pdf",
            pdf_sha256="2" * 64,
            diff_normativo={"inscricao_fim": "2027-02-15T23:59:59-03:00"},
            elaborado_por_id="user:gestor_01",
            homologado_por_id="user:gestor_01",
        )

    ret = Retificacao.publicar_retificacao(
        certame=certame_rascunho,
        resumo_publico="Retificação nº 01",
        fundamentacao="Prorrogação das inscrições",
        pdf_storage_key="editais/tre-2026-01/v2/retificacao-01.pdf",
        pdf_sha256="2" * 64,
        diff_normativo={"inscricao_fim": "2027-02-15T23:59:59-03:00"},
        elaborado_por_id="user:gestor_01",
        homologado_por_id="user:homologador_02",
    )
    certame_rascunho.refresh_from_db()

    assert ret.numero_sequencial == 1
    assert ret.before_pdf_sha256 == "1" * 64
    assert certame_rascunho.versao_vigente == 2
    assert certame_rascunho.edital_pdf_sha256 == "2" * 64

    with pytest.raises(PermissionDenied):
        ret.resumo_publico = "Tentativa de adulteração"
        ret.save()


@pytest.mark.django_db
def test_cronograma_window_boundaries_america_sao_paulo(certame_rascunho: Certame):
    inicio = datetime(2027, 1, 10, 10, 0, 0, tzinfo=SAO_PAULO_TZ)
    fim = datetime(2027, 1, 20, 23, 59, 59, tzinfo=SAO_PAULO_TZ)
    etapa = EtapaCronograma.objects.create(
        certame=certame_rascunho,
        codigo_etapa="RECURSO_GABARITO",
        titulo="Prazo Recursal do Gabarito Preliminar",
        inicio_em=inicio,
        fim_em=fim,
        publicada=True,
    )

    assert etapa.is_open(inicio - timedelta(milliseconds=1)) is False
    assert etapa.is_open(inicio) is True
    assert etapa.is_open(fim) is True
    assert etapa.is_open(fim + timedelta(milliseconds=1)) is False

    # Prorrogação por retificação substitui a janela anterior
    nova_etapa = EtapaCronograma.objects.create(
        certame=certame_rascunho,
        codigo_etapa="RECURSO_GABARITO",
        titulo="Prazo Recursal Prorrogado (Retificação 01)",
        inicio_em=inicio,
        fim_em=fim + timedelta(days=2),
        publicada=True,
    )
    etapa.superseded_by = nova_etapa
    etapa.save(update_fields=["superseded_by", "updated_at"])

    assert etapa.is_open(inicio + timedelta(hours=1)) is False
    assert nova_etapa.is_open(fim + timedelta(days=1)) is True
