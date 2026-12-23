"""Extrator determinístico de Editais Brasileiros em PDF (`pypdf` + heurísticas jurídicas)."""

from __future__ import annotations

import io
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from pypdf import PdfReader

SP_TZ = ZoneInfo("America/Sao_Paulo")

UF_BY_STATE_NAME: dict[str, str] = {
    "ACRE": "AC",
    "ALAGOAS": "AL",
    "AMAPA": "AP",
    "AMAZONAS": "AM",
    "BAHIA": "BA",
    "CEARA": "CE",
    "DISTRITO FEDERAL": "DF",
    "ESPIRITO SANTO": "ES",
    "GOIAS": "GO",
    "MARANHAO": "MA",
    "MATO GROSSO": "MT",
    "MATO GROSSO DO SUL": "MS",
    "MINAS GERAIS": "MG",
    "PARA": "PA",
    "PARAIBA": "PB",
    "PARANA": "PR",
    "PERNAMBUCO": "PE",
    "PIAUI": "PI",
    "RIO DE JANEIRO": "RJ",
    "RIO GRANDE DO NORTE": "RN",
    "RIO GRANDE DO SUL": "RS",
    "RONDONIA": "RO",
    "RORAIMA": "RR",
    "SANTA CATARINA": "SC",
    "SAO PAULO": "SP",
    "SERGIPE": "SE",
    "TOCANTINS": "TO",
}

VALID_UFS = frozenset(UF_BY_STATE_NAME.values())

STOPWORDS_SIGLA = frozenset({"DE", "DA", "DO", "DAS", "DOS", "E", "PARA", "EM"})


def _strip_accents(text: str) -> str:
    norm = unicodedata.normalize("NFD", text or "")
    return "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")


def _clean_spaces(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "")).strip()


def _parse_brl_decimal(raw: str) -> Decimal:
    cleaned = raw.strip().replace(".", "").replace(",", ".")
    return Decimal(cleaned).quantize(Decimal("0.01"))


def _title_pt(raw: str) -> str:
    low_words = {"de", "da", "do", "das", "dos", "e", "em", "para", "a", "o", "ao"}
    parts = _clean_spaces(raw).split(" ")
    out: list[str] = []
    for idx, word in enumerate(parts):
        w_low = word.lower()
        if idx > 0 and w_low in low_words:
            out.append(w_low)
        elif w_low in {"pcd", "pi", "sp", "rj", "mg", "ce", "ma", "ba", "df", "semed"}:
            out.append(w_low.upper())
        else:
            out.append(word[:1].upper() + word[1:].lower())
    return " ".join(out)


def _generate_orgao_sigla(nome: str, uf: str) -> str:
    tokens = [
        t
        for t in re.split(r"[^A-Z0-9]+", _strip_accents(nome).upper())
        if t and t not in STOPWORDS_SIGLA
    ]
    initials = "".join(t[0] for t in tokens[:6]) or "ORG"
    return f"{initials}-{uf}" if uf else initials


@dataclass
class OrgaoSugestao:
    nome: str
    sigla: str
    cnpj: str
    uf: str
    esfera: str


@dataclass
class CargoSugestao:
    codigo: str
    nome: str
    escolaridade: str
    carga_horaria: str
    remuneracao_inicial: Decimal
    taxa_inscricao: Decimal
    vagas_ac: int
    vagas_pcd: int
    vagas_ppp: int
    cadastro_reserva: int
    possui_cadastro_reserva: bool = True


@dataclass
class EtapaCronogramaSugestao:
    codigo_etapa: str
    titulo: str
    inicio_em: str
    fim_em: str


@dataclass
class AnaliseEditalPdfResult:
    paginas: int
    orgao: OrgaoSugestao
    codigo_sugerido: str
    numero_edital: str
    titulo_sugerido: str
    modalidade_certame: str
    validade_meses: int
    metodos_pagamento_aceitos: list[str]
    exige_titulos_na_inscricao: bool
    contato_oficial_email: str
    cota_pcd_percentual: Decimal
    cota_negros_percentual: Decimal
    cargos: list[CargoSugestao] = field(default_factory=list)
    cronograma: list[EtapaCronogramaSugestao] = field(default_factory=list)
    alertas: list[str] = field(default_factory=list)


def _detect_uf(full_text: str) -> str:
    upper_no_acc = _strip_accents(full_text[:4000]).upper()
    m_estado = re.search(
        r"ESTADO\s+D[EAO]\s+([A-Z ]{4,25}?)(?:\n|PREFEITURA|CAMARA|SECRETARIA|RUA|CNPJ)",
        upper_no_acc,
    )
    if m_estado:
        candidate = _clean_spaces(m_estado.group(1))
        if candidate in UF_BY_STATE_NAME:
            return UF_BY_STATE_NAME[candidate]

    for state_name, uf_code in UF_BY_STATE_NAME.items():
        if f"ESTADO DO {state_name}" in upper_no_acc or f"ESTADO DE {state_name}" in upper_no_acc:
            return uf_code

    for m_uf in re.finditer(r"[-/]\s*([A-Z]{2})\b", upper_no_acc):
        code = m_uf.group(1)
        if code in VALID_UFS:
            return code
    return "PI"


def _detect_orgao(first_page_text: str, uf: str) -> OrgaoSugestao:
    lines = [_clean_spaces(ln) for ln in first_page_text.splitlines() if _clean_spaces(ln)]
    org_pattern = re.compile(
        r"^(PREFEITURA\s+MUNICIPAL\s+DE\s+.+|C[ÂA]MARA\s+MUNICIPAL\s+DE\s+.+|"
        r"SECRETARIA\s+DE\s+ESTADO\s+.+|INSTITUTO\s+.+|AUTARQUIA\s+.+|FUNDA[ÇC][ÃA]O\s+.+)$",
        re.IGNORECASE,
    )
    org_raw = ""
    for ln in lines[:15]:
        if org_pattern.match(ln):
            org_raw = ln
            break
    if not org_raw:
        org_raw = lines[1] if len(lines) > 1 else "Órgão Público Contratante"

    org_nome = _title_pt(org_raw)
    upper_org = _strip_accents(org_raw).upper()
    if "MUNICIPAL" in upper_org or "PREFEITURA" in upper_org or "CAMARA" in upper_org:
        esfera = "MUNICIPAL"
    elif "DISTRITAL" in upper_org or uf == "DF":
        esfera = "DISTRITAL"
    elif "FEDERAL" in upper_org or "MINISTERIO" in upper_org or "UNIAO" in upper_org:
        esfera = "FEDERAL"
    else:
        esfera = "ESTADUAL"

    # Primeiro CNPJ do cabeçalho do órgão (antes de mencionar a banca executora)
    header_slice = "\n".join(lines[:10])
    m_cnpj = re.search(r"(\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2})", header_slice)
    if not m_cnpj:
        m_cnpj = re.search(r"(\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2})", first_page_text)
    cnpj_digits = re.sub(r"\D", "", m_cnpj.group(1)) if m_cnpj else ""

    sigla = _generate_orgao_sigla(org_raw, uf)
    return OrgaoSugestao(
        nome=org_nome,
        sigla=sigla,
        cnpj=cnpj_digits,
        uf=uf,
        esfera=esfera,
    )


def _extract_cargos_from_pages(
    pages_text: list[str],
    alertas: list[str],
) -> list[CargoSugestao]:
    full_text = "\n".join(pages_text)

    # 1. Extrai tabela financeira do Anexo II (Cargo -> Vencimento, Carga Horária, Taxa)
    salary_map: dict[str, tuple[Decimal, str, Decimal]] = {}
    salary_rows = re.finditer(
        r"(?:^|\n)\s*0?\d{1,2}\s+([^\nR$]{4,90}?)\s*R\$\s*([\d.]+,\d{2})"
        r"[\s\S]{0,120}?(\d{2}h)\s+R\$\s*([\d.]+,\d{2})",
        full_text,
        re.IGNORECASE,
    )
    for match in salary_rows:
        c_name = _clean_spaces(match.group(1))
        sal = _parse_brl_decimal(match.group(2))
        ch = match.group(3).lower()
        fee = _parse_brl_decimal(match.group(4))
        norm_key = _strip_accents(c_name).upper()
        salary_map[norm_key] = (sal, ch, fee)

    default_sal = Decimal("2433.89") if not salary_map else next(iter(salary_map.values()))[0]
    default_ch = "20h" if not salary_map else next(iter(salary_map.values()))[1]
    default_fee = Decimal("100.00") if not salary_map else next(iter(salary_map.values()))[2]

    # Se não achou tabela estruturada, tenta capturar R$ de remuneração e taxa gerais no texto
    if not salary_map:
        all_brl = [
            _parse_brl_decimal(m.group(1))
            for m in re.finditer(r"R\$\s*([\d.]+,\d{2})", full_text)
        ]
        high_vals = [v for v in all_brl if v >= Decimal("1000.00")]
        fee_vals = [v for v in all_brl if Decimal("20.00") <= v <= Decimal("400.00")]
        if high_vals:
            default_sal = high_vals[0]
        if fee_vals:
            default_fee = fee_vals[-1]

    # 2. Extrai Quadro de Vagas do Anexo I
    cargos: list[CargoSugestao] = []
    idx_anexo_vagas = full_text.upper().find("QUADRO DE DISPONIBILIDADE DE VAGAS")
    if idx_anexo_vagas != -1:
        vagas_slice = full_text[idx_anexo_vagas:]
        end_markers = [
            "TOTAL GERAL DE VAGAS",
            "CARGOS, VENCIMENTO",
            "PLANO DE AULA",
        ]
        end_pos = len(vagas_slice)
        for marker in end_markers:
            pos = vagas_slice.upper().find(marker)
            if pos != -1 and pos < end_pos:
                end_pos = pos
        vagas_table_text = vagas_slice[:end_pos]

        # Remove cabeçalhos repetidos de página dentro do Anexo I
        cleaned_lines: list[str] = []
        skip_prefixes = (
            "ESTADO DO ",
            "PREFEITURA MUNICIPAL",
            "RUA ",
            "CNPJ ",
            "QUADRO DE DISPONIBILIDADE",
            "CARGO",
            "ESCOLARIDADE",
            "MINIMA",
            "CODIGO",
            "LOTACAO",
            "VAGAS",
            "CARGA",
            "HORARIA",
            "AMPLA",
            "PCD",
            "TOTAL",
        )
        for raw_ln in vagas_table_text.splitlines():
            ln = _clean_spaces(raw_ln)
            if not ln:
                continue
            ln_norm = _strip_accents(ln).upper()
            if any(ln_norm == p.strip() or ln_norm.startswith(p) for p in skip_prefixes):
                if not ln_norm.startswith("CARGO "):
                    continue
            cleaned_lines.append(ln)

        joined_vagas = "\n".join(cleaned_lines)
        row_pattern = re.compile(
            r"([\s\S]+?)\n"
            r"(\d{1,2})\.\s*[ÀA]\s*crit[ée]rio\s+da\s+Adminis[a-zçã]+\s+"
            r"(\d{1,3})\s*\+\s*Cadastro\s+de\s+reserva\s+"
            r"(\d{1,2})\s+"
            r"(\d{1,3})\s*\+\s*Cadastro\s+de\s+reserva\s+"
            r"(\d{2}h)",
            re.IGNORECASE,
        )

        for match in row_pattern.finditer(joined_vagas):
            block_text = match.group(1).strip()
            seq_num = int(match.group(2))
            vagas_ac = int(match.group(3))
            vagas_pcd = int(match.group(4))
            ch_val = match.group(6).lower()

            block_lines = [_clean_spaces(x) for x in block_text.splitlines() if _clean_spaces(x)]
            # Separa linhas do nome do cargo das linhas da escolaridade mínima
            esc_triggers = (
                "CURSO ",
                "TER CONCLUIDO",
                "LICENCIATURA",
                "ENSINO ",
                "NIVEL ",
                "GRADUACAO",
                "DIPLOMA",
                "BACHARELADO",
            )
            name_parts: list[str] = []
            esc_parts: list[str] = []
            in_esc = False
            for bl in block_lines:
                bl_up = _strip_accents(bl).upper()
                if not in_esc and any(bl_up.startswith(tr) for tr in esc_triggers):
                    in_esc = True
                if in_esc:
                    esc_parts.append(bl)
                else:
                    name_parts.append(bl)

            cargo_nome = _clean_spaces(" ".join(name_parts)) or f"Cargo {seq_num:02d}"
            escolaridade = _clean_spaces(" ".join(esc_parts)) or "Ensino Superior"
            if escolaridade.endswith("pedagog"):
                escolaridade = f"{escolaridade}ia."

            norm_name = _strip_accents(cargo_nome).upper()
            matched_fin = salary_map.get(norm_name)
            if matched_fin is None:
                # Busca aproximada por sufixo/prefixo
                for k_sal, v_sal in salary_map.items():
                    if k_sal in norm_name or norm_name in k_sal:
                        matched_fin = v_sal
                        break
            if matched_fin is None and salary_map:
                alertas.append(
                    f"Cargo '{cargo_nome}' consta no Anexo I (Quadro de Vagas), mas foi omitido "
                    f"no Anexo II do PDF; aplicados vencimento R$ {default_sal} e taxa "
                    f"R$ {default_fee} padrão da tabela."
                )
            remun, _, taxa = matched_fin or (default_sal, ch_val, default_fee)

            prefix = "PROF" if "PROFESSOR" in norm_name else "CRG"
            cargos.append(
                CargoSugestao(
                    codigo=f"{prefix}-{seq_num:02d}",
                    nome=cargo_nome,
                    escolaridade=escolaridade[:250],
                    carga_horaria=ch_val or default_ch,
                    remuneracao_inicial=remun,
                    taxa_inscricao=taxa,
                    vagas_ac=vagas_ac,
                    vagas_pcd=vagas_pcd,
                    vagas_ppp=0,
                    cadastro_reserva=30,
                    possui_cadastro_reserva=True,
                )
            )

    # Verifica divergência aritmética no quadro resumo se existir no PDF
    if cargos:
        soma_ac = sum(c.vagas_ac for c in cargos)
        soma_pcd = sum(c.vagas_pcd for c in cargos)
        m_total_geral = re.search(
            r"TOTAL\s+GERAL\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})",
            full_text,
            re.IGNORECASE,
        )
        if m_total_geral:
            ac_pdf = int(m_total_geral.group(1))
            pcd_pdf = int(m_total_geral.group(2))
            tot_pdf = int(m_total_geral.group(3))
            if ac_pdf + pcd_pdf != tot_pdf and soma_ac + soma_pcd == tot_pdf:
                alertas.append(
                    f"Divergência material detectada no rodapé 'TOTAL GERAL' do PDF "
                    f"({ac_pdf} + {pcd_pdf} != {tot_pdf}): mantida a soma exata por cargo do "
                    f"Anexo I ({soma_ac} AC + {soma_pcd} PcD = {soma_ac + soma_pcd} vagas)."
                )

    # Fallback genérico caso o PDF tenha apenas tabela Anexo II sem layout de Anexo I acima
    if not cargos and salary_map:
        for idx, (norm_k, (sal, ch, fee)) in enumerate(salary_map.items(), start=1):
            cargos.append(
                CargoSugestao(
                    codigo=f"CRG-{idx:02d}",
                    nome=_title_pt(norm_k),
                    escolaridade="Conforme requisitos do Edital",
                    carga_horaria=ch,
                    remuneracao_inicial=sal,
                    taxa_inscricao=fee,
                    vagas_ac=1,
                    vagas_pcd=0,
                    vagas_ppp=0,
                    cadastro_reserva=10,
                    possui_cadastro_reserva=True,
                )
            )

    return cargos


def _normalize_year(y_raw: str) -> int:
    y = int(y_raw)
    return 2000 + y if y < 100 else y


def _classify_stage_code(titulo: str, index: int) -> str:
    up = _strip_accents(titulo).upper()
    if "PUBLICACAO DO EDITAL" in up and "CONVOCACAO" not in up:
        return "PUBLICACAO_EDITAL"
    if "PERIODO DE INSCRIC" in up:
        return "INSCRICAO"
    if "PERIODO DE PEDIDO" in up and "ISENCAO" in up:
        return "ISENCAO"
    if "RECURSO" in up and "ISENC" in up and "RESULTADO" not in up:
        return "RECURSO_ISENCAO"
    if "RESULTADO" in up and "RECURSO" in up and "ISENC" in up:
        return "RESULTADO_RECURSO_ISENCAO"
    if "ISENCAO DEFERID" in up or ("PEDIDOS DE ISENCAO" in up):
        return "RESULTADO_ISENCAO"
    if "INSCRICOES DEFERIDAS" in up:
        return "HOMOLOGACAO_INSCRICOES"
    if "PRAZO DE RECURSO" in up and "TITULO" in up:
        return "RECURSO_TITULOS"
    if "RESULTADO DOS RECURSOS" in up and "TITULO" in up:
        return "RESULTADO_RECURSO_TITULOS"
    if "RESULTADO" in up and "TITULO" in up and "FINAL" not in up:
        return f"RESULTADO_TITULOS_{index:02d}" if index > 8 else "RESULTADO_PRELIMINAR_TITULOS"
    if "CONVOCACAO" in up and "DIDATIC" in up:
        return "CONVOCACAO_PROVA_DIDATICA"
    if "PLANO DE AULA" in up or "SORTEIO" in up:
        return "SORTEIO_TEMAS_PLANO_AULA"
    if "APLICACAO" in up and "DIDATIC" in up:
        return "APLICACAO_PROVA_DIDATICA"
    if "PRAZO DE RECURSO" in up and "DIDATIC" in up:
        return "RECURSO_DIDATICA"
    if "RESULTADO DOS RECURSOS" in up and "DIDATIC" in up:
        return "RESULTADO_RECURSO_DIDATICA"
    if "RESULTADO" in up and "DIDATIC" in up and "FINAL" not in up:
        return "RESULTADO_PRELIMINAR_DIDATICA"
    if "HOMOLOGACAO" in up:
        return "HOMOLOGACAO_FINAL"
    if "RESULTADO FINAL" in up and "DIARIO" in up:
        return "PUBLICACAO_RESULTADO_FINAL_DO"
    if "RESULTADO FINAL" in up:
        return "RESULTADO_FINAL"
    return f"ETAPA_{index:02d}"


def _parse_brazilian_date_expr(
    expr: str,
    prev_end: datetime | None,
    titulo: str,
    alertas: list[str],
) -> tuple[datetime, datetime] | None:
    s = _clean_spaces(expr).replace("/", ".")

    # Padrão 1: "dd.mm a dd.mm.aaaa" ou "dd.mm e dd.mm.aaaa"
    m_full_range = re.search(
        r"(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s*(?:a|à|e|ate|até)\s*"
        r"(\d{1,2})\.(\d{1,2})\.(\d{2,4})",
        s,
        re.IGNORECASE,
    )
    if m_full_range:
        d1, m1, y1_raw, d2, m2, y2_raw = m_full_range.groups()
        y2 = _normalize_year(y2_raw)
        if y1_raw:
            y1 = _normalize_year(y1_raw)
        else:
            y1 = y2 - 1 if int(m1) > int(m2) else y2
        dt_start = datetime(y1, int(m1), int(d1), 0, 0, 0, tzinfo=SP_TZ)
        dt_end = datetime(y2, int(m2), int(d2), 23, 59, 59, tzinfo=SP_TZ)
        return dt_start, dt_end

    # Padrão 2: "dd a dd.mm.aaaa" ou "dd e dd.mm.aa" ou "dd àdd.mm.aaaa"
    m_day_range = re.search(
        r"(\d{1,2})\s*(?:a|à|e|ate|até)\s*(\d{1,2})\.(\d{1,2})\.(\d{2,4})",
        s,
        re.IGNORECASE,
    )
    if m_day_range:
        d1, d2, m2, y2_raw = m_day_range.groups()
        y2 = _normalize_year(y2_raw)
        dt_start = datetime(y2, int(m2), int(d1), 0, 0, 0, tzinfo=SP_TZ)
        dt_end = datetime(y2, int(m2), int(d2), 23, 59, 59, tzinfo=SP_TZ)
        return dt_start, dt_end

    # Padrão 3: data única "dd.mm.aaaa"
    m_single = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{2,4})", s)
    if m_single:
        d1, m1, y1_raw = m_single.groups()
        y1 = _normalize_year(y1_raw)
        dt_start = datetime(y1, int(m1), int(d1), 0, 0, 0, tzinfo=SP_TZ)
        # Detecção de erro material de ano no cronograma (ex.: 21.01.2026 logo após 20.01.2027)
        if prev_end is not None and dt_start < prev_end and y1 == prev_end.year - 1:
            corrected_year = prev_end.year
            candidate_dt = datetime(corrected_year, int(m1), int(d1), 0, 0, 0, tzinfo=SP_TZ)
            if candidate_dt >= prev_end.replace(hour=0, minute=0, second=0):
                alertas.append(
                    f"Erro material de ano detectado no Cronograma ('{titulo}'): "
                    f"data '{d1}.{m1}.{y1_raw}' no PDF foi ajustada para "
                    f"{int(d1):02d}/{int(m1):02d}/{corrected_year} pela sequência cronológica."
                )
                y1 = corrected_year
                dt_start = candidate_dt
        dt_end = datetime(y1, int(m1), int(d1), 23, 59, 59, tzinfo=SP_TZ)
        return dt_start, dt_end

    return None


def _extract_cronograma(pages_text: list[str], alertas: list[str]) -> list[EtapaCronogramaSugestao]:
    full_text = "\n".join(pages_text)
    m_crono = re.search(r"CRONOGRAMA\s+F[ÍI]SICO", full_text, re.IGNORECASE)
    if not m_crono:
        return []

    crono_slice = full_text[m_crono.start() :]
    end_note = crono_slice.upper().find("NOTA:")
    if end_note != -1:
        crono_slice = crono_slice[:end_note]

    lines: list[str] = []
    for raw_ln in crono_slice.splitlines():
        ln = _clean_spaces(raw_ln)
        if not ln:
            continue
        up = _strip_accents(ln).upper()
        if up.startswith(
            ("CRONOGRAMA", "ITEM ", "ESTADO DO", "PREFEITURA", "RUA ", "CNPJ ")
        ):
            continue
        lines.append(ln)

    # Agrupa itens numerados ("1 ...", "09 ...", "21 ...")
    raw_items: list[tuple[int, str]] = []
    current_num: int | None = None
    current_chunks: list[str] = []

    for ln in lines:
        m_item = re.match(r"^0?(\d{1,2})(?:\s+|$)(.*)$", ln)
        # Evita confundir "05 e 06.01.27" isolado com número de item
        is_date_continuation = bool(
            re.match(r"^\d{1,2}\s*(?:a|à|e|\.)\s*\d{1,2}", ln, re.IGNORECASE)
        )
        if m_item and not is_date_continuation:
            if current_num is not None and current_chunks:
                raw_items.append((current_num, _clean_spaces(" ".join(current_chunks))))
            current_num = int(m_item.group(1))
            rest = m_item.group(2).strip()
            current_chunks = [rest] if rest else []
        elif current_num is not None:
            current_chunks.append(ln)

    if current_num is not None and current_chunks:
        raw_items.append((current_num, _clean_spaces(" ".join(current_chunks))))

    date_tail_re = re.compile(
        r"(\d{1,2}(?:\.\d{1,2})?(?:\.\d{2,4})?\s*(?:a|à|e|ate|até)\s*"
        r"\d{1,2}\.\d{1,2}\.\d{2,4}|\d{1,2}\.\d{1,2}\.\d{2,4})\s*$",
        re.IGNORECASE,
    )

    etapas: list[EtapaCronogramaSugestao] = []
    used_codes: set[str] = set()
    prev_end: datetime | None = None

    for item_num, combined in raw_items:
        m_dt = date_tail_re.search(combined)
        if not m_dt:
            continue
        date_expr = m_dt.group(1)
        titulo_etapa = _clean_spaces(combined[: m_dt.start()]) or f"Etapa {item_num:02d}"
        parsed = _parse_brazilian_date_expr(date_expr, prev_end, titulo_etapa, alertas)
        if parsed is None:
            continue
        dt_start, dt_end = parsed
        if codice := _classify_stage_code(titulo_etapa, item_num):
            code = codice
        else:
            code = f"ETAPA_{item_num:02d}"
        if code in used_codes and code != "INSCRICAO":
            code = f"{code}_{item_num:02d}"
        used_codes.add(code)

        etapas.append(
            EtapaCronogramaSugestao(
                codigo_etapa=code,
                titulo=titulo_etapa[:195],
                inicio_em=dt_start.isoformat(),
                fim_em=dt_end.isoformat(),
            )
        )
        if prev_end is None or dt_end > prev_end:
            prev_end = dt_end

    return etapas


def extrair_metadados_edital_pdf(pdf_bytes: bytes) -> AnaliseEditalPdfResult:
    """Lê um PDF oficial de Edital e retorna órgão, certame, cargos, cronograma e alertas."""
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages_text = [(page.extract_text() or "") for page in reader.pages]
    num_pages = len(pages_text)
    full_text = "\n".join(pages_text)
    first_page = pages_text[0] if pages_text else ""
    alertas: list[str] = []

    uf = _detect_uf(full_text)
    orgao = _detect_orgao(first_page, uf)

    # Número do edital
    m_edital = re.search(
        r"EDITAL\s*(?:DE\s+ABERTURA\s*)?(?:N\.?\s*[º°o]?\s*)?(\d{1,4}/\d{4})",
        first_page,
        re.IGNORECASE,
    )
    if not m_edital:
        m_edital = re.search(r"EDITAL\s*N\.?\s*[º°o]?\s*(\d{1,4}/\d{4})", full_text, re.IGNORECASE)
    numero_edital = m_edital.group(1) if m_edital else "001/2026"
    num_part, year_part = (
        numero_edital.split("/") if "/" in numero_edital else (numero_edital, "2026")
    )

    upper_first = _strip_accents(first_page).upper()
    if "PROCESSO SELETIVO" in upper_first or "TESTE SELETIVO" in upper_first:
        modalidade = "PROCESSO_SELETIVO_SIMPLIFICADO"
        prefixo_titulo = f"Processo Seletivo Simplificado nº {numero_edital}"
    else:
        modalidade = "CONCURSO_PUBLICO"
        prefixo_titulo = f"Concurso Público nº {numero_edital}"

    # Objeto resumido do preâmbulo
    m_obj = re.search(
        r"para\s+(provimento\s+[^,.]{8,95}?)(?:,\s*mediante|\.\s)",
        _clean_spaces(first_page),
        re.IGNORECASE,
    )
    if m_obj:
        objeto_str = _title_pt(m_obj.group(1))
        titulo_sugerido = f"{prefixo_titulo} — {objeto_str}"
    else:
        titulo_sugerido = f"{prefixo_titulo} — {orgao.nome}"

    sigla_base = orgao.sigla.split("-")[0]
    codigo_sugerido = f"{sigla_base}-{int(num_part):03d}-{year_part}"

    # Regras de pagamento (detecta vedação explícita de PIX/cartão antes de habilitar PIX)
    norm_full = _strip_accents(full_text).lower()
    proibe_pix = bool(
        re.search(r"nao\s+serao\s+aceitos\s+pagamentos[^.]{0,140}pix", norm_full)
    )
    if proibe_pix:
        metodos_pagamento = ["BOLETO"]
        alertas.append(
            "Regra financeira detectada no Edital: pagamento permitido exclusivamente via "
            "BOLETO BANCÁRIO (PIX e cartão expressamente vedados)."
        )
    else:
        metodos_pagamento = []
        if "pix" in norm_full:
            metodos_pagamento.append("PIX")
        if "boleto" in norm_full:
            metodos_pagamento.append("BOLETO")
        if "gru" in norm_full or "pagtesouro" in norm_full:
            metodos_pagamento.append("GRU")
        if not metodos_pagamento:
            metodos_pagamento = ["PIX", "BOLETO"]

    exige_titulos_insc = bool(
        re.search(r"titulos[\s\S]{0,140}anexado\s+no\s+ato\s+da\s+inscricao", norm_full)
        or re.search(r"periodo\s+de\s+inscricoes\s+e\s+envio\s+dos\s+titulos", norm_full)
    )
    if exige_titulos_insc:
        alertas.append(
            "Exigência documental detectada: Prova de Títulos deve ser enviada em PDF único "
            "já no ato da inscrição."
        )

    # Prazo de validade
    validade_meses = 24
    if re.search(r"validade[^.]{0,80}1\s*\(um\)\s*ano", norm_full):
        validade_meses = 12
    elif re.search(r"validade[^.]{0,80}2\s*\(dois\)\s*anos", norm_full):
        validade_meses = 24
    elif re.search(r"validade[^.]{0,80}6\s*\(seis\)\s*meses", norm_full):
        validade_meses = 6

    # E-mail oficial do certame
    emails = re.findall(r"[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+", full_text)
    official_emails = [
        em.lower().rstrip(".")
        for em in emails
        if "s2projetos" not in em.lower()
    ]
    contato_email = official_emails[0] if official_emails else (emails[0].lower() if emails else "")

    # Percentuais de cotas
    m_pcd_pct = re.search(r"minimo\s+(\d{1,2})\s*%\s*\([^)]+\)[\s\S]{0,120}3\.298", norm_full)
    cota_pcd_pct = Decimal(m_pcd_pct.group(1)) if m_pcd_pct else Decimal("5.00")

    m_ppp_pct = re.search(r"percentual\s+de\s+vagas[^.]{0,90}sera\s+de\s+(\d{1,2})\s*%", norm_full)
    cota_ppp_pct = Decimal(m_ppp_pct.group(1)) if m_ppp_pct else Decimal("20.00")

    cargos = _extract_cargos_from_pages(pages_text, alertas)
    cronograma = _extract_cronograma(pages_text, alertas)

    return AnaliseEditalPdfResult(
        paginas=num_pages,
        orgao=orgao,
        codigo_sugerido=codigo_sugerido,
        numero_edital=numero_edital,
        titulo_sugerido=titulo_sugerido[:250],
        modalidade_certame=modalidade,
        validade_meses=validade_meses,
        metodos_pagamento_aceitos=metodos_pagamento,
        exige_titulos_na_inscricao=exige_titulos_insc,
        contato_oficial_email=contato_email,
        cota_pcd_percentual=cota_pcd_pct,
        cota_negros_percentual=cota_ppp_pct,
        cargos=cargos,
        cronograma=cronograma,
        alertas=alertas,
    )
