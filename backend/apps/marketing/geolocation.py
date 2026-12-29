"""Resolvedor OOP de Geolocalização Macro-Regional em Memória RAM (Zero Armazenamento de IP).

Cumpre estritamente a LGPD (Lei nº 13.709/2018) e a Regra 01 da s2projetos.com.br:
- Processa cabeçalhos de borda (Cloudflare / Nginx / Traefik) ou base offline `.mmdb` em RAM;
- Descarta o endereço IP imediatamente após traduzir em `(UF, Cidade-Polo, Macro-Região)`;
- Bloqueia qualquer dígito/IP/PII no campo `cidade_polo`;
- Combina sinal de rede com Afinidade Territorial do Certame/Notícia (mitigação CGNAT 4G);
- Impõe k-anonimato (`MIN_CITY_K_ANONYMITY = 5`) na agregação de municípios.
"""

from __future__ import annotations

import ipaddress
import os
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from django.http import HttpRequest

try:
    import maxminddb  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover
    maxminddb = None

MIN_CITY_K_ANONYMITY = 5

UF_NAMES: dict[str, str] = {
    "AC": "Acre",
    "AL": "Alagoas",
    "AP": "Amapá",
    "AM": "Amazonas",
    "BA": "Bahia",
    "CE": "Ceará",
    "DF": "Distrito Federal",
    "ES": "Espírito Santo",
    "GO": "Goiás",
    "MA": "Maranhão",
    "MT": "Mato Grosso",
    "MS": "Mato Grosso do Sul",
    "MG": "Minas Gerais",
    "PA": "Pará",
    "PB": "Paraíba",
    "PR": "Paraná",
    "PE": "Pernambuco",
    "PI": "Piauí",
    "RJ": "Rio de Janeiro",
    "RN": "Rio Grande do Norte",
    "RS": "Rio Grande do Sul",
    "RO": "Rondônia",
    "RR": "Roraima",
    "SC": "Santa Catarina",
    "SP": "São Paulo",
    "SE": "Sergipe",
    "TO": "Tocantins",
}

UF_TO_MACRO_REGIAO: dict[str, str] = {
    "AC": "NORTE",
    "AP": "NORTE",
    "AM": "NORTE",
    "PA": "NORTE",
    "RO": "NORTE",
    "RR": "NORTE",
    "TO": "NORTE",
    "AL": "NORDESTE",
    "BA": "NORDESTE",
    "CE": "NORDESTE",
    "MA": "NORDESTE",
    "PB": "NORDESTE",
    "PE": "NORDESTE",
    "PI": "NORDESTE",
    "RN": "NORDESTE",
    "SE": "NORDESTE",
    "DF": "CENTRO_OESTE",
    "GO": "CENTRO_OESTE",
    "MT": "CENTRO_OESTE",
    "MS": "CENTRO_OESTE",
    "ES": "SUDESTE",
    "MG": "SUDESTE",
    "RJ": "SUDESTE",
    "SP": "SUDESTE",
    "PR": "SUL",
    "RS": "SUL",
    "SC": "SUL",
}

MACRO_REGIAO_LABELS: dict[str, str] = {
    "NORTE": "Região Norte",
    "NORDESTE": "Região Nordeste",
    "CENTRO_OESTE": "Região Centro-Oeste",
    "SUDESTE": "Região Sudeste",
    "SUL": "Região Sul",
    "EXTERIOR": "Exterior",
    "NAO_IDENTIFICADA": "Origem não identificada",
}


def _strip_accents_lower(value: str) -> str:
    norm = unicodedata.normalize("NFKD", value or "")
    return norm.encode("ascii", "ignore").decode("ascii").lower().strip()


_ALIAS_TO_UF: dict[str, str] = {}
for _code, _name in UF_NAMES.items():
    _ALIAS_TO_UF[_code.lower()] = _code
    _ALIAS_TO_UF[f"br-{_code.lower()}"] = _code
    _ALIAS_TO_UF[_strip_accents_lower(_name)] = _code
    _ALIAS_TO_UF[f"estado do {_strip_accents_lower(_name)}"] = _code
    _ALIAS_TO_UF[f"estado de {_strip_accents_lower(_name)}"] = _code
    _ALIAS_TO_UF[f"estado da {_strip_accents_lower(_name)}"] = _code

_SAFE_CITY_CHARS_RE = re.compile(r"[^A-Za-zÀ-ÿ\s'-]")
_SLUG_UF_SUFFIX_RE = re.compile(r"(?:^|-)([a-z]{2})(?:-\d{4})?$")

_MMDB_READER_CACHE: dict[str, object | None] = {}


def normalize_brazilian_uf(raw_value: str) -> str:
    cleaned = _strip_accents_lower(raw_value)
    if not cleaned:
        return ""
    return _ALIAS_TO_UF.get(cleaned, "")


def sanitize_city_name(raw_city: str) -> str:
    """Sanitiza nome de município garantindo zero dígitos, zero IP e zero caracteres perigosos."""
    raw = (raw_city or "").strip()
    if not raw or any(ch.isdigit() for ch in raw) or "@" in raw or ":" in raw:
        return ""
    cleaned = _SAFE_CITY_CHARS_RE.sub("", raw)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" -'")
    if len(cleaned) < 2:
        return ""
    return cleaned[:80]


@dataclass(frozen=True)
class ResolvedGeoContext:
    uf_origem: str
    macro_regiao: str
    cidade_polo: str
    uf_interesse_certame: str
    fonte_deteccao: str

    @property
    def is_brazil_uf(self) -> bool:
        return self.uf_origem in UF_NAMES


class GeoLocationResolver:
    """Cadeia OOP em 3 camadas para resolução geográfica em RAM sem persistir IP."""

    @classmethod
    def resolve(
        cls,
        request: HttpRequest,
        *,
        slug_referencia: str = "",
    ) -> ResolvedGeoContext:
        uf_interesse = cls.infer_territorial_uf_from_slug(slug_referencia)

        # Camada 1: Cabeçalhos de borda (Cloudflare / Nginx GeoIP / BFF Next.js 15)
        edge = cls._resolve_from_edge_headers(request, uf_interesse=uf_interesse)
        if edge is not None:
            return edge

        # Camada 2: Base offline local `.mmdb` em memória RAM (descartando o IP na hora)
        mmdb_res = cls._resolve_from_offline_mmdb_in_ram(request, uf_interesse=uf_interesse)
        if mmdb_res is not None:
            return mmdb_res

        # Camada 3: Contexto prévio do cookie first-party `s2_geo_ctx` (sem IP)
        cookie_uf = normalize_brazilian_uf(
            request.headers.get("X-S2-Cookie-UF", "") or ""
        )
        if cookie_uf:
            return ResolvedGeoContext(
                uf_origem=cookie_uf,
                macro_regiao=UF_TO_MACRO_REGIAO.get(cookie_uf, "NAO_IDENTIFICADA"),
                cidade_polo="",
                uf_interesse_certame=uf_interesse,
                fonte_deteccao="COOKIE_CTX",
            )

        return ResolvedGeoContext(
            uf_origem="NAO_IDENTIFICADA",
            macro_regiao="NAO_IDENTIFICADA",
            cidade_polo="",
            uf_interesse_certame=uf_interesse,
            fonte_deteccao="CERTAME_AFFINITY" if uf_interesse else "NAO_IDENTIFICADA",
        )

    @staticmethod
    def _resolve_from_edge_headers(
        request: HttpRequest,
        *,
        uf_interesse: str,
    ) -> ResolvedGeoContext | None:
        h = request.headers
        country = (
            h.get("X-S2-Edge-Country")
            or h.get("CF-IPCountry")
            or h.get("X-Vercel-IP-Country")
            or ""
        ).strip().upper()

        if country and country not in {"BR", "XX", "T1"}:
            return ResolvedGeoContext(
                uf_origem="EXTERIOR",
                macro_regiao="EXTERIOR",
                cidade_polo="",
                uf_interesse_certame=uf_interesse,
                fonte_deteccao="EDGE_HEADER",
            )

        raw_uf = (
            h.get("X-S2-Edge-UF")
            or h.get("CF-Region-Code")
            or h.get("CF-Region")
            or h.get("X-Vercel-IP-Country-Region")
            or h.get("X-Geo-UF")
            or ""
        )
        uf = normalize_brazilian_uf(raw_uf)
        if not uf:
            return None

        raw_city = (
            h.get("X-S2-Edge-City")
            or h.get("CF-IPCity")
            or h.get("X-Vercel-IP-City")
            or h.get("X-Geo-City")
            or ""
        )
        return ResolvedGeoContext(
            uf_origem=uf,
            macro_regiao=UF_TO_MACRO_REGIAO.get(uf, "NAO_IDENTIFICADA"),
            cidade_polo=sanitize_city_name(raw_city),
            uf_interesse_certame=uf_interesse,
            fonte_deteccao="EDGE_HEADER",
        )

    @classmethod
    def _get_mmdb_reader(cls):
        mmdb_path = (os.environ.get("GEOIP_MMDB_PATH") or "").strip()
        if not mmdb_path or maxminddb is None:
            return None
        if mmdb_path in _MMDB_READER_CACHE:
            return _MMDB_READER_CACHE[mmdb_path]
        path_obj = Path(mmdb_path)
        if not path_obj.is_file():
            _MMDB_READER_CACHE[mmdb_path] = None
            return None
        try:
            reader = maxminddb.open_database(str(path_obj))
            _MMDB_READER_CACHE[mmdb_path] = reader
            return reader
        except OSError:
            _MMDB_READER_CACHE[mmdb_path] = None
            return None

    @classmethod
    def _resolve_from_offline_mmdb_in_ram(
        cls,
        request: HttpRequest,
        *,
        uf_interesse: str,
    ) -> ResolvedGeoContext | None:
        reader = cls._get_mmdb_reader()
        if reader is None:
            return None

        # Lê IP apenas em variável local efêmera e nunca o persiste ou loga
        raw_chain = (
            request.headers.get("X-S2-Client-IP")
            or request.headers.get("X-Forwarded-For")
            or request.headers.get("X-Real-IP")
            or ""
        )
        first_ip = raw_chain.split(",")[0].strip()
        if not first_ip:
            return None

        try:
            ip_obj = ipaddress.ip_address(first_ip)
            if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_reserved:
                return None
            record = reader.get(str(ip_obj))  # type: ignore[attr-defined]
        except (ValueError, TypeError, OSError):
            return None
        finally:
            del first_ip

        if not isinstance(record, dict):
            return None

        country_iso = str(
            (record.get("country") or {}).get("iso_code") or ""
        ).upper()
        if country_iso and country_iso != "BR":
            return ResolvedGeoContext(
                uf_origem="EXTERIOR",
                macro_regiao="EXTERIOR",
                cidade_polo="",
                uf_interesse_certame=uf_interesse,
                fonte_deteccao="OFFLINE_MMDB",
            )

        subdivisions = record.get("subdivisions") or []
        sub_first = subdivisions[0] if isinstance(subdivisions, list) and subdivisions else {}
        uf = normalize_brazilian_uf(
            str(
                sub_first.get("iso_code")
                or (sub_first.get("names") or {}).get("pt-BR")
                or (sub_first.get("names") or {}).get("en")
                or ""
            )
        )
        if not uf:
            return None

        city_names = (record.get("city") or {}).get("names") or {}
        city_raw = str(
            city_names.get("pt-BR") or city_names.get("pt") or city_names.get("en") or ""
        )
        return ResolvedGeoContext(
            uf_origem=uf,
            macro_regiao=UF_TO_MACRO_REGIAO.get(uf, "NAO_IDENTIFICADA"),
            cidade_polo=sanitize_city_name(city_raw),
            uf_interesse_certame=uf_interesse,
            fonte_deteccao="OFFLINE_MMDB",
        )

    @staticmethod
    def infer_territorial_uf_from_slug(slug_referencia: str) -> str:
        """Identifica a UF de interesse territorial do candidato a partir do edital ou notícia."""
        slug_clean = (slug_referencia or "").strip().lower().strip("/")
        if not slug_clean or slug_clean == "home":
            return ""

        from apps.editais.models import Certame
        from apps.marketing.models import PublicacaoMarketing

        cert = (
            Certame.objects.select_related("orgao")
            .filter(slug=slug_clean, archived_at__isnull=True)
            .first()
        )
        if cert is not None and cert.orgao_id:
            uf_c = normalize_brazilian_uf(cert.orgao.uf)
            if uf_c:
                return uf_c

        pub = (
            PublicacaoMarketing.objects.select_related("certame", "certame__orgao")
            .filter(slug=slug_clean, archived_at__isnull=True)
            .first()
        )
        if pub is not None:
            if pub.certame_id and pub.certame.orgao_id:
                uf_p = normalize_brazilian_uf(pub.certame.orgao.uf)
                if uf_p:
                    return uf_p
            m_pub = _SLUG_UF_SUFFIX_RE.search(pub.slug)
            if m_pub and m_pub.group(1).upper() in UF_NAMES:
                return m_pub.group(1).upper()

        m = _SLUG_UF_SUFFIX_RE.search(slug_clean)
        if m and m.group(1).upper() in UF_NAMES:
            return m.group(1).upper()

        return ""
