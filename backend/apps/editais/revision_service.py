"""Serviço transacional de Edição Segura de Editais e cálculo de Diff Antes/Depois."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.core_audit.models import AuditLogEntry
from apps.editais.models import (
    SHA256_HEX_RE,
    Cargo,
    Certame,
    CertameEdicaoHistorico,
    CertameStatus,
    EtapaCronograma,
    ModalidadeCertame,
    ModalidadeVaga,
    OrgaoContratante,
    ReservaVaga,
    TipoEventoEdicaoCertame,
)
from apps.editais.storage import save_normative_pdf, versioned_pdf_key
from apps.inscricoes.models import Inscricao

SP_TZ = ZoneInfo("America/Sao_Paulo")


@dataclass
class CargoEditSpec:
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_ac: int
    vagas_ppp: int
    vagas_pcd: int
    cadastro_reserva: int
    possui_cadastro_reserva: bool = True


@dataclass
class EtapaEditSpec:
    codigo_etapa: str
    titulo: str
    inicio_em: datetime
    fim_em: datetime


def _fmt_dt_sp(dt: datetime) -> str:
    return dt.astimezone(SP_TZ).replace(microsecond=0).isoformat()


def _fmt_dt_human(iso_str: str) -> str:
    try:
        dt = datetime.fromisoformat(iso_str).astimezone(SP_TZ)
        return dt.strftime("%d/%m/%Y %H:%M")
    except ValueError:
        return iso_str


def build_certame_snapshot(certame: Certame) -> dict[str, Any]:
    """Gera fotografia estruturada canônica do certame, cargos/reservas e cronograma vigente."""
    cargos_qs = (
        certame.cargos.filter(archived_at__isnull=True)
        .prefetch_related("reservas_vagas")
        .order_by("codigo")
    )
    cargos_snap: list[dict[str, Any]] = []
    for cg in cargos_qs:
        reservas = {
            r.modalidade: r.quantidade_vagas
            for r in cg.reservas_vagas.filter(archived_at__isnull=True)
        }
        cargos_snap.append(
            {
                "codigo": cg.codigo,
                "nome": cg.nome,
                "escolaridade": cg.escolaridade,
                "carga_horaria": cg.carga_horaria,
                "remuneracao_inicial": str(cg.remuneracao_inicial.quantize(Decimal("0.01"))),
                "taxa_inscricao": str(cg.taxa_inscricao.quantize(Decimal("0.01"))),
                "vagas_ac": reservas.get(ModalidadeVaga.AMPLA_CONCORRENCIA, cg.vagas_imediatas),
                "vagas_pcd": reservas.get(ModalidadeVaga.PCD, 0),
                "vagas_ppp": reservas.get(ModalidadeVaga.NEGROS_PPP, 0),
                "vagas_imediatas": cg.vagas_imediatas,
                "cadastro_reserva": cg.cadastro_reserva,
                "possui_cadastro_reserva": cg.possui_cadastro_reserva,
            }
        )

    etapas_qs = certame.cronograma.filter(
        archived_at__isnull=True,
        superseded_by__isnull=True,
        publicada=True,
    ).order_by("inicio_em", "codigo_etapa")
    etapas_snap = [
        {
            "codigo_etapa": et.codigo_etapa,
            "titulo": et.titulo,
            "inicio_em": _fmt_dt_sp(et.inicio_em),
            "fim_em": _fmt_dt_sp(et.fim_em),
        }
        for et in etapas_qs
    ]

    return {
        "metadados": {
            "orgao_id": str(certame.orgao_id),
            "orgao_sigla": certame.orgao.sigla,
            "orgao_nome": certame.orgao.nome,
            "codigo": certame.codigo,
            "titulo": certame.titulo,
            "numero_edital": certame.numero_edital,
            "modalidade_certame": certame.modalidade_certame,
            "validade_meses": certame.validade_meses,
            "metodos_pagamento_aceitos": list(certame.metodos_pagamento_aceitos or []),
            "exige_titulos_na_inscricao": bool(certame.exige_titulos_na_inscricao),
            "contato_oficial_email": certame.contato_oficial_email or "",
            "edital_pdf_sha256": certame.edital_pdf_sha256 or "",
        },
        "cargos": cargos_snap,
        "cronograma": etapas_snap,
    }


METADATA_LABELS: tuple[tuple[str, str], ...] = (
    ("orgao_sigla", "Órgão Contratante"),
    ("titulo", "Título Oficial do Certame"),
    ("numero_edital", "Número do Edital"),
    ("modalidade_certame", "Modalidade Jurídica"),
    ("validade_meses", "Validade do Certame (meses)"),
    ("metodos_pagamento_aceitos", "Meios de Pagamento Aceitos"),
    ("exige_titulos_na_inscricao", "Exigência de Prova de Títulos na Inscrição"),
    ("contato_oficial_email", "E-mail Oficial de Contato"),
    ("edital_pdf_sha256", "Hash SHA-256 do PDF Oficial"),
)

CARGO_FIELD_LABELS: tuple[tuple[str, str], ...] = (
    ("nome", "Denominação"),
    ("escolaridade", "Escolaridade Mínima"),
    ("carga_horaria", "Jornada"),
    ("remuneracao_inicial", "Vencimento Inicial (R$)"),
    ("taxa_inscricao", "Taxa de Inscrição (R$)"),
    ("vagas_ac", "Vagas Ampla Concorrência (AC)"),
    ("vagas_pcd", "Vagas PcD"),
    ("vagas_ppp", "Vagas Cotas PPP"),
    ("cadastro_reserva", "Cadastro Reserva"),
)


def _human_val(val: Any) -> str:
    if isinstance(val, bool):
        return "Sim" if val else "Não"
    if isinstance(val, list):
        return ", ".join(str(x) for x in val) if val else "(Nenhum)"
    s = str(val) if val is not None else ""
    return s if s != "" else "(Vazio)"


def compute_structured_diff(
    before_snap: dict[str, Any],
    after_snap: dict[str, Any],
) -> list[dict[str, str]]:
    """Compara dois snapshots canônicos e devolve lista detalhada de mudanças Antes -> Depois."""
    diffs: list[dict[str, str]] = []

    b_meta = before_snap.get("metadados", {})
    a_meta = after_snap.get("metadados", {})
    for key, label in METADATA_LABELS:
        if b_meta.get(key) != a_meta.get(key):
            diffs.append(
                {
                    "escopo": "CERTAME",
                    "campo": key,
                    "rotulo": label,
                    "antes": _human_val(b_meta.get(key)),
                    "depois": _human_val(a_meta.get(key)),
                }
            )

    b_cargos = {c["codigo"]: c for c in before_snap.get("cargos", [])}
    a_cargos = {c["codigo"]: c for c in after_snap.get("cargos", [])}

    for cod, b_cg in b_cargos.items():
        if cod not in a_cargos:
            diffs.append(
                {
                    "escopo": f"CARGO:{cod}",
                    "campo": "cargo_arquivado",
                    "rotulo": f"Cargo {cod} ({b_cg['nome']})",
                    "antes": (
                        f"Ativo ({b_cg['vagas_imediatas']} vagas | "
                        f"R$ {b_cg['remuneracao_inicial']})"
                    ),
                    "depois": "Arquivado (sem inscritos)",
                }
            )

    for cod, a_cg in a_cargos.items():
        if cod not in b_cargos:
            diffs.append(
                {
                    "escopo": f"CARGO:{cod}",
                    "campo": "cargo_adicionado",
                    "rotulo": f"Novo Cargo {cod} ({a_cg['nome']})",
                    "antes": "(Inexistente)",
                    "depois": (
                        f"{a_cg['vagas_imediatas']} vagas imediatas | "
                        f"R$ {a_cg['remuneracao_inicial']} | Taxa R$ {a_cg['taxa_inscricao']}"
                    ),
                }
            )
        else:
            b_cg = b_cargos[cod]
            for f_key, f_label in CARGO_FIELD_LABELS:
                if b_cg.get(f_key) != a_cg.get(f_key):
                    diffs.append(
                        {
                            "escopo": f"CARGO:{cod}",
                            "campo": f_key,
                            "rotulo": f"Cargo {cod} ({a_cg['nome']}) — {f_label}",
                            "antes": _human_val(b_cg.get(f_key)),
                            "depois": _human_val(a_cg.get(f_key)),
                        }
                    )

    b_etapas = {e["codigo_etapa"]: e for e in before_snap.get("cronograma", [])}
    a_etapas = {e["codigo_etapa"]: e for e in after_snap.get("cronograma", [])}

    for cod_et, b_et in b_etapas.items():
        if cod_et not in a_etapas:
            diffs.append(
                {
                    "escopo": f"CRONOGRAMA:{cod_et}",
                    "campo": "etapa_arquivada",
                    "rotulo": f"Etapa {cod_et} ({b_et['titulo']})",
                    "antes": (
                        f"{_fmt_dt_human(b_et['inicio_em'])} até "
                        f"{_fmt_dt_human(b_et['fim_em'])}"
                    ),
                    "depois": "Arquivada",
                }
            )

    for cod_et, a_et in a_etapas.items():
        if cod_et not in b_etapas:
            diffs.append(
                {
                    "escopo": f"CRONOGRAMA:{cod_et}",
                    "campo": "etapa_adicionada",
                    "rotulo": f"Nova Etapa {cod_et} ({a_et['titulo']})",
                    "antes": "(Inexistente)",
                    "depois": (
                        f"{_fmt_dt_human(a_et['inicio_em'])} até "
                        f"{_fmt_dt_human(a_et['fim_em'])}"
                    ),
                }
            )
        else:
            b_et = b_etapas[cod_et]
            if b_et["titulo"] != a_et["titulo"]:
                diffs.append(
                    {
                        "escopo": f"CRONOGRAMA:{cod_et}",
                        "campo": "titulo",
                        "rotulo": f"Cronograma [{cod_et}] — Descrição",
                        "antes": b_et["titulo"],
                        "depois": a_et["titulo"],
                    }
                )
            if b_et["inicio_em"] != a_et["inicio_em"]:
                diffs.append(
                    {
                        "escopo": f"CRONOGRAMA:{cod_et}",
                        "campo": "inicio_em",
                        "rotulo": f"Cronograma [{a_et['titulo']}] — Início",
                        "antes": _fmt_dt_human(b_et["inicio_em"]),
                        "depois": _fmt_dt_human(a_et["inicio_em"]),
                    }
                )
            if b_et["fim_em"] != a_et["fim_em"]:
                diffs.append(
                    {
                        "escopo": f"CRONOGRAMA:{cod_et}",
                        "campo": "fim_em",
                        "rotulo": f"Cronograma [{a_et['titulo']}] — Encerramento",
                        "antes": _fmt_dt_human(b_et["fim_em"]),
                        "depois": _fmt_dt_human(a_et["fim_em"]),
                    }
                )

    return diffs


def get_inscritos_por_cargo(certame: Certame) -> dict[str, int]:
    rows = (
        Inscricao.objects.filter(certame=certame, archived_at__isnull=True)
        .values("cargo__codigo")
        .annotate(total=Count("id"))
    )
    return {r["cargo__codigo"]: r["total"] for r in rows}


@transaction.atomic
def aplicar_edicao_auditada_certame(
    *,
    certame_id,
    orgao: OrgaoContratante,
    titulo: str,
    numero_edital: str,
    modalidade_certame: str,
    validade_meses: int,
    metodos_pagamento_aceitos: list[str],
    exige_titulos_na_inscricao: bool,
    contato_oficial_email: str,
    edital_pdf_sha256: str,
    raw_pdf_bytes: bytes | None,
    cargos_in: list[CargoEditSpec],
    etapas_in: list[EtapaEditSpec],
    motivo: str,
    actor_id: str,
    actor_role: str,
    expected_updated_at: str = "",
) -> tuple[Certame, CertameEdicaoHistorico]:
    """Aplica edição transacional protegendo integridade, inscritos, SoD e gravando histórico."""
    locked = (
        Certame.objects.select_for_update()
        .select_related("orgao")
        .get(pk=certame_id, archived_at__isnull=True)
    )

    if locked.status in {CertameStatus.ENCERRADO, CertameStatus.ANULADO}:
        raise ValidationError("Certames encerrados ou anulados são imutáveis.")

    if expected_updated_at.strip():
        try:
            exp_dt = datetime.fromisoformat(expected_updated_at.strip())
            delta_sec = abs((locked.updated_at - exp_dt).total_seconds())
            if delta_sec > 1.0:
                raise ValidationError(
                    "Conflito de concorrência: outro operador editou este edital enquanto sua "
                    "tela estava aberta. Recarregue os dados antes de salvar."
                )
        except ValueError:
            pass

    eh_rascunho = locked.status == CertameStatus.RASCUNHO
    motivo_limpo = motivo.strip()
    if not eh_rascunho and len(motivo_limpo) < 10:
        raise ValidationError(
            "Para editar um edital já publicado, informe o motivo/fundamentação legal da "
            "alteração com pelo menos 10 caracteres."
        )
    if not motivo_limpo:
        motivo_limpo = "Ajuste de parametrização durante elaboração do rascunho"

    if not cargos_in:
        raise ValidationError("O certame deve manter ao menos um cargo ativo.")
    if not etapas_in:
        raise ValidationError("O certame deve manter ao menos uma etapa no cronograma.")

    for et in etapas_in:
        if et.inicio_em >= et.fim_em:
            raise ValidationError(
                f"Na etapa '{et.titulo}', a data/hora inicial deve ser anterior à final."
            )

    seen_cargos: set[str] = set()
    for cg in cargos_in:
        cod = cg.codigo.strip().upper()
        if not cod:
            raise ValidationError("Todos os cargos devem possuir código identificador.")
        if cod in seen_cargos:
            raise ValidationError(f"Código de cargo duplicado: {cod}.")
        seen_cargos.add(cod)

    seen_etapas: set[str] = set()
    for et in etapas_in:
        cod_et = et.codigo_etapa.strip().upper()
        if not cod_et:
            raise ValidationError("Todas as etapas do cronograma devem possuir um código.")
        if cod_et in seen_etapas:
            raise ValidationError(f"Código de etapa duplicado no cronograma: {cod_et}.")
        seen_etapas.add(cod_et)

    sha_novo = edital_pdf_sha256.strip().lower() or locked.edital_pdf_sha256
    if sha_novo and not SHA256_HEX_RE.match(sha_novo):
        raise ValidationError("Hash SHA-256 do PDF deve possuir 64 caracteres hexadecimais.")

    before_snap = build_certame_snapshot(locked)
    before_sha = locked.edital_pdf_sha256
    versao_antes = locked.versao_vigente
    now = timezone.now()

    # 1. Protege cargos que já possuem candidatos inscritos e reconcilia sem Hard Delete
    inscritos_map = get_inscritos_por_cargo(locked)
    all_existing_cargos = {
        c.codigo: c for c in Cargo.objects.select_for_update().filter(certame=locked)
    }
    incoming_codes = {c.codigo.strip().upper() for c in cargos_in}

    for existing_code, existing_cg in all_existing_cargos.items():
        if existing_cg.archived_at is None and existing_code not in incoming_codes:
            qtd_insc = inscritos_map.get(existing_code, 0)
            if qtd_insc > 0:
                raise ValidationError(
                    f"Integridade protegida: não é permitido remover o cargo {existing_code} "
                    f"({existing_cg.nome}) pois já existem {qtd_insc} inscrição(ões) ativa(s)."
                )
            existing_cg.archived_at = now
            existing_cg.save(update_fields=["archived_at", "updated_at"])
            for rv in existing_cg.reservas_vagas.filter(archived_at__isnull=True):
                rv.archived_at = now
                rv.save(update_fields=["archived_at", "updated_at"])

    for spec in cargos_in:
        c_code = spec.codigo.strip().upper()
        vagas_tot = spec.vagas_ac + spec.vagas_ppp + spec.vagas_pcd
        if c_code in all_existing_cargos:
            cg_obj = all_existing_cargos[c_code]
            cg_obj.archived_at = None
            cg_obj.nome = spec.nome.strip()
            cg_obj.escolaridade = spec.escolaridade.strip()[:255]
            cg_obj.carga_horaria = spec.carga_horaria.strip() or "40h"
            cg_obj.remuneracao_inicial = spec.remuneracao_inicial
            cg_obj.taxa_inscricao = spec.taxa_inscricao
            cg_obj.vagas_imediatas = vagas_tot
            cg_obj.cadastro_reserva = spec.cadastro_reserva
            cg_obj.possui_cadastro_reserva = spec.possui_cadastro_reserva
            cg_obj.save()
        else:
            cg_obj = Cargo.objects.create(
                certame=locked,
                codigo=c_code,
                nome=spec.nome.strip(),
                escolaridade=spec.escolaridade.strip()[:255],
                carga_horaria=spec.carga_horaria.strip() or "40h",
                remuneracao_inicial=spec.remuneracao_inicial,
                taxa_inscricao=spec.taxa_inscricao,
                vagas_imediatas=vagas_tot,
                cadastro_reserva=spec.cadastro_reserva,
                possui_cadastro_reserva=spec.possui_cadastro_reserva,
            )

        for mod_code, qtd_mod in (
            (ModalidadeVaga.AMPLA_CONCORRENCIA, spec.vagas_ac),
            (ModalidadeVaga.NEGROS_PPP, spec.vagas_ppp),
            (ModalidadeVaga.PCD, spec.vagas_pcd),
        ):
            ReservaVaga.objects.update_or_create(
                cargo=cg_obj,
                modalidade=mod_code,
                defaults={"quantidade_vagas": qtd_mod, "archived_at": None},
            )

    # 2. Reconcilia Cronograma preservando cadeia histórica via `superseded_by` (zero Hard Delete)
    active_stages = {
        et.codigo_etapa: et
        for et in EtapaCronograma.objects.select_for_update().filter(
            certame=locked,
            archived_at__isnull=True,
            superseded_by__isnull=True,
        )
    }
    incoming_stage_codes = {e.codigo_etapa.strip().upper() for e in etapas_in}

    for st_code, old_st in active_stages.items():
        if st_code not in incoming_stage_codes:
            old_st.archived_at = now
            old_st.save(update_fields=["archived_at", "updated_at"])

    for st_spec in etapas_in:
        st_code = st_spec.codigo_etapa.strip().upper()[:64]
        st_title = st_spec.titulo.strip()[:200]
        if st_code in active_stages:
            prev_st = active_stages[st_code]
            same_title = prev_st.titulo == st_title
            same_ini = _fmt_dt_sp(prev_st.inicio_em) == _fmt_dt_sp(st_spec.inicio_em)
            same_fim = _fmt_dt_sp(prev_st.fim_em) == _fmt_dt_sp(st_spec.fim_em)
            if same_title and same_ini and same_fim:
                continue
            new_st = EtapaCronograma.objects.create(
                certame=locked,
                codigo_etapa=st_code,
                titulo=st_title,
                inicio_em=st_spec.inicio_em,
                fim_em=st_spec.fim_em,
                publicada=True,
            )
            prev_st.superseded_by = new_st
            prev_st.save(update_fields=["superseded_by", "updated_at"])
        else:
            EtapaCronograma.objects.create(
                certame=locked,
                codigo_etapa=st_code,
                titulo=st_title,
                inicio_em=st_spec.inicio_em,
                fim_em=st_spec.fim_em,
                publicada=True,
            )

    # 3. Atualiza metadados de Certame
    allowed_pay = [
        m.strip().upper()
        for m in (metodos_pagamento_aceitos or ["BOLETO"])
        if m.strip().upper() in {"PIX", "BOLETO", "GRU"}
    ] or ["BOLETO"]
    mod_val = (
        modalidade_certame
        if modalidade_certame in ModalidadeCertame.values
        else locked.modalidade_certame
    )

    locked.orgao = orgao
    locked.titulo = titulo.strip()
    locked.numero_edital = numero_edital.strip()
    locked.modalidade_certame = mod_val
    locked.validade_meses = max(1, min(60, validade_meses))
    locked.metodos_pagamento_aceitos = allowed_pay
    locked.exige_titulos_na_inscricao = exige_titulos_na_inscricao
    locked.contato_oficial_email = contato_oficial_email.strip().lower()
    locked.edital_pdf_sha256 = sha_novo
    locked.ultimo_editor_id = actor_id

    # Calcula snapshot novo e verifica se houve mudança real
    after_snap = build_certame_snapshot(locked)
    diff_campos = compute_structured_diff(before_snap, after_snap)
    if not diff_campos:
        raise ValidationError(
            "Nenhuma alteração foi detectada em relação aos dados atuais do certame."
        )

    if not eh_rascunho:
        locked.versao_vigente += 1

    if sha_novo:
        new_key = versioned_pdf_key(locked.slug, locked.versao_vigente, sha_novo)
        locked.edital_pdf_key = new_key
        if raw_pdf_bytes is not None:
            save_normative_pdf(storage_key=new_key, pdf_bytes=raw_pdf_bytes)

    locked.full_clean()
    locked.save()

    tipo_evt = (
        TipoEventoEdicaoCertame.EDICAO_RASCUNHO
        if eh_rascunho
        else TipoEventoEdicaoCertame.EDICAO_PUBLICADO_VERSIONADA
    )
    audit_action = "CERTAME_DRAFT_EDITED" if eh_rascunho else "CERTAME_PUBLISHED_EDITED"

    audit_entry = AuditLogEntry.objects.create(
        actor_id=actor_id,
        actor_role=actor_role,
        action=audit_action,
        entity_type="Certame",
        entity_id=str(locked.pk),
        before_hash=before_sha,
        after_hash=locked.edital_pdf_sha256,
        diff_payload={
            "codigo": locked.codigo,
            "status": locked.status,
            "versao_antes": versao_antes,
            "versao_depois": locked.versao_vigente,
            "motivo": motivo_limpo,
            "total_campos_alterados": len(diff_campos),
            "mudancas": diff_campos,
        },
    )

    historico = CertameEdicaoHistorico.registrar_evento(
        certame=locked,
        tipo_evento=tipo_evt,
        actor_id=actor_id,
        actor_role=actor_role,
        motivo=motivo_limpo,
        status_no_momento=locked.status,
        versao_antes=versao_antes,
        versao_depois=locked.versao_vigente,
        before_pdf_sha256=before_sha,
        after_pdf_sha256=locked.edital_pdf_sha256,
        before_snapshot=before_snap,
        after_snapshot=after_snap,
        diff_campos=diff_campos,
        audit_entry_hash=audit_entry.entry_hash,
    )

    # Verifica se existe Q de checagem sem warnings de import
    _ = Q()
    return locked, historico
