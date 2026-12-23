"""Comando `seed_inicial`: arquiva demo fictício e popula o Edital real nº 002/2026 (PMBL-PI)."""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import RoleAssignment, SystemRole
from apps.core_audit.lgpd import compute_sha256_bytes
from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    Cargo,
    Certame,
    CertameEdicaoHistorico,
    CertameStatus,
    EsferaAdministrativa,
    EtapaCronograma,
    ModalidadeCertame,
    ModalidadeVaga,
    OrgaoContratante,
    ReservaVaga,
    TipoEventoEdicaoCertame,
)
from apps.editais.pdf_extractor import extrair_metadados_edital_pdf
from apps.editais.revision_service import build_certame_snapshot
from apps.editais.storage import save_normative_pdf, staging_pdf_key, versioned_pdf_key
from apps.inscricoes.models import Inscricao, InscricaoStatus

SP_TZ = ZoneInfo("America/Sao_Paulo")
FIXTURE_PDF = (
    Path(__file__).resolve().parents[3]
    / "editais"
    / "fixtures"
    / "edital_buriti_dos_lopes_002_2026.pdf"
)


def _archive_legacy_demo_records(now) -> int:
    """Arquiva de modo auditável o certame fictício anterior sem violar proibição de Hard Delete."""
    archived_count = 0
    legacy_certames = Certame.objects.filter(
        codigo__in=["EDITAL-2026-001"],
        archived_at__isnull=True,
    )
    for old_cert in legacy_certames:
        for insc in Inscricao.objects.filter(certame=old_cert, archived_at__isnull=True):
            insc.status = InscricaoStatus.CANCELADA
            insc.archived_at = now
            insc.save(update_fields=["status", "archived_at", "updated_at"])
            for cob in insc.cobrancas.filter(archived_at__isnull=True):
                cob.archived_at = now
                cob.save(update_fields=["archived_at", "updated_at"])

        for cg in old_cert.cargos.filter(archived_at__isnull=True):
            cg.archived_at = now
            cg.save(update_fields=["archived_at", "updated_at"])

        for et in old_cert.cronograma.filter(archived_at__isnull=True):
            et.archived_at = now
            et.save(update_fields=["archived_at", "updated_at"])

        old_cert.status = CertameStatus.ANULADO
        old_cert.archived_at = now
        old_cert.save(update_fields=["status", "archived_at", "updated_at"])
        archived_count += 1

        AuditLogEntry.objects.create(
            actor_id="system:seed_inicial",
            actor_role="PLATFORM_BOOTSTRAP",
            action="LEGACY_DEMO_CERTAME_ARCHIVED",
            entity_type="Certame",
            entity_id=str(old_cert.pk),
            diff_payload={
                "codigo": old_cert.codigo,
                "reason": "Substituído pelo Edital real parametrizado PMBL-002-2026 (PDF-First)",
            },
        )

    for old_org in OrgaoContratante.objects.filter(
        cnpj="00394460005887",
        archived_at__isnull=True,
    ):
        old_org.ativo = False
        old_org.archived_at = now
        old_org.save(update_fields=["ativo", "archived_at", "updated_at"])

    return archived_count


class Command(BaseCommand):
    help = (
        "Popula perfis RBAC/SoD, arquiva demo fictício anterior e cadastra o Edital oficial "
        "nº 002/2026 da Prefeitura Municipal de Buriti dos Lopes - PI a partir do PDF real."
    )

    @transaction.atomic
    def handle(self, *args, **options):
        now = timezone.now()
        created_roles = 0
        for role_code, _role_label in SystemRole.choices:
            _, created = Group.objects.get_or_create(name=role_code)
            if created:
                created_roles += 1

        user_model = get_user_model()
        staff_matrix = [
            ("gestor.edital", "gestor@s2projetos.local", SystemRole.GESTOR_EDITAL),
            ("homologador", "homologador@s2projetos.local", SystemRole.HOMOLOGADOR),
            ("avaliador.cego", "avaliador@s2projetos.local", SystemRole.AVALIADOR),
            ("comissao.cotas", "cotas@s2projetos.local", SystemRole.COMISSAO_COTAS),
            ("perito.pcd", "pericia@s2projetos.local", SystemRole.PERICIA_PCD),
            ("financeiro", "financeiro@s2projetos.local", SystemRole.FINANCEIRO),
            ("rh.orgao", "rh@s2projetos.local", SystemRole.RH_ORGAO),
            ("auditor", "auditor@s2projetos.local", SystemRole.AUDITOR_CONTROLE_INTERNO),
        ]
        for uname, uemail, role_code in staff_matrix:
            staff_user, u_created = user_model.objects.get_or_create(
                username=uname,
                defaults={"email": uemail, "is_active": True},
            )
            if u_created:
                staff_user.set_password("S2Admin@2026")
                staff_user.save(update_fields=["password"])
            RoleAssignment.objects.get_or_create(
                user=staff_user,
                role=role_code,
                certame_scope_id=None,
                orgao_scope_id=None,
                defaults={"assigned_by_id": "system:seed_inicial", "active": True},
            )

        archived_demos = _archive_legacy_demo_records(now)

        if not FIXTURE_PDF.exists():
            raise RuntimeError(f"PDF oficial de referência não encontrado em {FIXTURE_PDF}")

        pdf_bytes = FIXTURE_PDF.read_bytes()
        pdf_sha = compute_sha256_bytes(pdf_bytes)
        analise = extrair_metadados_edital_pdf(pdf_bytes)

        slug = "pmbl-pi-edital-002-2026"
        pdf_key = versioned_pdf_key(slug, 1, pdf_sha)
        save_normative_pdf(storage_key=staging_pdf_key(pdf_sha), pdf_bytes=pdf_bytes)
        save_normative_pdf(storage_key=pdf_key, pdf_bytes=pdf_bytes)

        orgao, _ = OrgaoContratante.objects.update_or_create(
            cnpj="06554455000135",
            defaults={
                "nome": "Prefeitura Municipal de Buriti dos Lopes",
                "sigla": "PMBL-PI",
                "uf": "PI",
                "esfera": EsferaAdministrativa.MUNICIPAL,
                "ativo": True,
                "archived_at": None,
            },
        )

        certame, certame_created = Certame.objects.get_or_create(
            codigo="PMBL-002-2026",
            defaults={
                "orgao": orgao,
                "slug": slug,
                "titulo": (
                    "Processo Seletivo Simplificado nº 002/2026 — Provimento Temporário de "
                    "Professores (SEMED)"
                ),
                "numero_edital": "002/2026",
                "modalidade_certame": ModalidadeCertame.PROCESSO_SELETIVO_SIMPLIFICADO,
                "validade_meses": 12,
                "metodos_pagamento_aceitos": ["BOLETO"],
                "exige_titulos_na_inscricao": True,
                "contato_oficial_email": "seletivosemedburitidoslopes@gmail.com",
                "elaborado_por_id": "staff:gestor.edital",
                "edital_pdf_key": pdf_key,
                "edital_pdf_sha256": pdf_sha,
                "regras_desempate": {
                    "estatuto_idoso_60_mais": True,
                    "idade_corte_referencia": "ENCERRAMENTO_INSCRICOES",
                    "criteria_order": [
                        "IDADE_60_MAIS",
                        "TITULOS",
                        "MAIOR_IDADE_DIAS",
                    ],
                },
                "pesos_avaliacao": {
                    "prova_titulos_max": "10.0",
                    "prova_titulos_min_eliminatorio": "1.0",
                    "prova_didatica_max": "10.0",
                    "prova_didatica_min_eliminatorio": "6.0",
                    "aprovacao_min_percentual": "60.0",
                    "multiplicador_convocacao_didatica": 3,
                    "multiplicador_classificacao_final": 5,
                },
            },
        )

        if certame_created:
            for cg_sug in analise.cargos:
                vagas_tot = cg_sug.vagas_ac + cg_sug.vagas_pcd + cg_sug.vagas_ppp
                cargo = Cargo.objects.create(
                    certame=certame,
                    codigo=cg_sug.codigo,
                    nome=cg_sug.nome,
                    escolaridade=cg_sug.escolaridade,
                    carga_horaria=cg_sug.carga_horaria,
                    remuneracao_inicial=cg_sug.remuneracao_inicial,
                    taxa_inscricao=cg_sug.taxa_inscricao,
                    vagas_imediatas=vagas_tot,
                    cadastro_reserva=cg_sug.cadastro_reserva,
                    possui_cadastro_reserva=True,
                )
                pcd_pct = (
                    (Decimal(cg_sug.vagas_pcd) * Decimal("100.00") / Decimal(vagas_tot)).quantize(
                        Decimal("0.01")
                    )
                    if vagas_tot > 0 and cg_sug.vagas_pcd > 0
                    else Decimal("5.00")
                )
                ReservaVaga.objects.bulk_create(
                    [
                        ReservaVaga(
                            cargo=cargo,
                            modalidade=ModalidadeVaga.AMPLA_CONCORRENCIA,
                            quantidade_vagas=cg_sug.vagas_ac,
                            percentual_aplicado=Decimal("75.00"),
                        ),
                        ReservaVaga(
                            cargo=cargo,
                            modalidade=ModalidadeVaga.NEGROS_PPP,
                            quantidade_vagas=cg_sug.vagas_ppp,
                            percentual_aplicado=Decimal("20.00"),
                            ordem_alternancia=[3, 5, 8, 10],
                        ),
                        ReservaVaga(
                            cargo=cargo,
                            modalidade=ModalidadeVaga.PCD,
                            quantidade_vagas=cg_sug.vagas_pcd,
                            percentual_aplicado=pcd_pct,
                            ordem_alternancia=[5, 21, 41],
                        ),
                    ]
                )

            for et_sug in analise.cronograma:
                dt_ini = datetime.fromisoformat(et_sug.inicio_em)
                dt_fim = datetime.fromisoformat(et_sug.fim_em)
                if et_sug.codigo_etapa == "INSCRICAO" and dt_ini > now:
                    dt_ini = (now - timedelta(hours=1)).astimezone(SP_TZ)
                EtapaCronograma.objects.create(
                    certame=certame,
                    codigo_etapa=et_sug.codigo_etapa,
                    titulo=et_sug.titulo,
                    inicio_em=dt_ini,
                    fim_em=dt_fim,
                    publicada=True,
                )

        # Garante que a janela de inscrição esteja aberta no ambiente local para testes imediatos
        etapa_insc = (
            EtapaCronograma.objects.filter(
                certame=certame,
                codigo_etapa="INSCRICAO",
                superseded_by__isnull=True,
                archived_at__isnull=True,
            )
            .order_by("-inicio_em")
            .first()
        )
        if etapa_insc is not None and not etapa_insc.is_open(now):
            nova_fim = (
                etapa_insc.fim_em
                if etapa_insc.fim_em > now + timedelta(days=1)
                else now + timedelta(days=15)
            )
            etapa_insc.inicio_em = now - timedelta(hours=1)
            etapa_insc.fim_em = nova_fim
            etapa_insc.save(update_fields=["inicio_em", "fim_em", "updated_at"])

        if certame.status == CertameStatus.RASCUNHO:
            certame.transition_to(
                CertameStatus.PUBLICADO,
                actor_id="staff:homologador",
                actor_role=SystemRole.HOMOLOGADOR,
                reason=(
                    "Publicação homologada em 4 olhos do Edital nº 002/2026 (Buriti dos Lopes - PI)"
                ),
            )
            certame.transition_to(
                CertameStatus.INSCRICOES_ABERTAS,
                actor_id="staff:homologador",
                actor_role=SystemRole.HOMOLOGADOR,
                reason="Abertura oficial da janela de inscrições e envio de Prova de Títulos",
            )

        if not AuditLogEntry.objects.filter(
            action="REAL_PDF_BASELINE_SEEDED",
            entity_id=str(certame.pk),
        ).exists():
            seed_audit = AuditLogEntry.objects.create(
                actor_id="system:seed_inicial",
                actor_role="PLATFORM_BOOTSTRAP",
                action="REAL_PDF_BASELINE_SEEDED",
                entity_type="Certame",
                entity_id=str(certame.pk),
                after_hash=pdf_sha,
                diff_payload={
                    "certame_codigo": certame.codigo,
                    "orgao_cnpj": orgao.cnpj,
                    "cargos_parametrizados": certame.cargos.filter(
                        archived_at__isnull=True
                    ).count(),
                    "etapas_cronograma": certame.cronograma.filter(
                        archived_at__isnull=True
                    ).count(),
                    "metodos_pagamento": certame.metodos_pagamento_aceitos,
                    "archived_legacy_demos": archived_demos,
                },
            )
        else:
            seed_audit = (
                AuditLogEntry.objects.filter(entity_id=str(certame.pk)).order_by("-id").first()
            )

        if not CertameEdicaoHistorico.objects.filter(certame=certame).exists():
            snap = build_certame_snapshot(certame)
            CertameEdicaoHistorico.registrar_evento(
                certame=certame,
                tipo_evento=TipoEventoEdicaoCertame.CRIACAO_RASCUNHO,
                actor_id=certame.elaborado_por_id,
                actor_role=SystemRole.GESTOR_EDITAL,
                motivo=(
                    "Cadastro inaugural parametrizado a partir do PDF oficial do "
                    "Edital nº 002/2026 — Prefeitura Municipal de Buriti dos Lopes - PI"
                ),
                status_no_momento=certame.status,
                versao_antes=1,
                versao_depois=certame.versao_vigente,
                after_pdf_sha256=pdf_sha,
                after_snapshot=snap,
                diff_campos=[
                    {
                        "escopo": "CERTAME",
                        "campo": "criacao",
                        "rotulo": "Parametrização Inicial via PDF Oficial",
                        "antes": "(Inexistente)",
                        "depois": (
                            f"{certame.titulo} — 9 cargos de Professor (38 vagas + CR) e "
                            "20 etapas do Cronograma Físico"
                        ),
                    }
                ],
                audit_entry_hash=seed_audit.entry_hash if seed_audit else "",
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"[seed_inicial] Concluído. Demos arquivados: {archived_demos}; "
                f"Certame parametrizado via PDF: {certame.codigo} ({certame.status}) "
                f"com {certame.cargos.filter(archived_at__isnull=True).count()} cargos e "
                f"SHA-256={pdf_sha[:16]}..."
            )
        )
