"""Validadores e Value Objects OOP de Endereço Residencial e Contato do Candidato (SOLID / LGPD)."""

from __future__ import annotations

import re
from dataclasses import dataclass

from apps.core_audit.lgpd import only_digits

VALID_BRAZIL_UFS: frozenset[str] = frozenset(
    {
        "AC",
        "AL",
        "AP",
        "AM",
        "BA",
        "CE",
        "DF",
        "ES",
        "GO",
        "MA",
        "MT",
        "MS",
        "MG",
        "PA",
        "PB",
        "PR",
        "PE",
        "PI",
        "RJ",
        "RN",
        "RS",
        "RO",
        "RR",
        "SC",
        "SP",
        "SE",
        "TO",
    }
)

VALID_BRAZIL_DDDS: frozenset[str] = frozenset(
    {
        "11",
        "12",
        "13",
        "14",
        "15",
        "16",
        "17",
        "18",
        "19",
        "21",
        "22",
        "24",
        "27",
        "28",
        "31",
        "32",
        "33",
        "34",
        "35",
        "37",
        "38",
        "41",
        "42",
        "43",
        "44",
        "45",
        "46",
        "47",
        "48",
        "49",
        "51",
        "53",
        "54",
        "55",
        "61",
        "62",
        "63",
        "64",
        "65",
        "66",
        "67",
        "68",
        "69",
        "71",
        "73",
        "74",
        "75",
        "77",
        "79",
        "81",
        "82",
        "83",
        "84",
        "85",
        "86",
        "87",
        "88",
        "89",
        "91",
        "92",
        "93",
        "94",
        "95",
        "96",
        "97",
        "98",
        "99",
    }
)

ENDERECO_TEXT_RE = re.compile(r"^[A-ZÀ-ÖØ-Ý0-9'.,ºª/() -]+$")
NUMERO_IMOVEL_RE = re.compile(r"^(S/N|[A-Z0-9][A-Z0-9 ./-]{0,19})$")


def format_brazil_phone(raw_value: str) -> str:
    """Formata 10 ou 11 dígitos como `(00) 0000-0000` ou `(00) 90000-0000`."""
    digits = only_digits(raw_value)
    if len(digits) == 11:
        return f"({digits[:2]}) {digits[2:7]}-{digits[7:]}"
    if len(digits) == 10:
        return f"({digits[:2]}) {digits[2:6]}-{digits[6:]}"
    return ""


def format_brazil_cep(raw_value: str) -> str:
    """Formata 8 dígitos numéricos como `00000-000`."""
    digits = only_digits(raw_value)
    if len(digits) == 8:
        return f"{digits[:5]}-{digits[5:]}"
    return ""


def _normalize_upper_text(raw: str) -> str:
    return " ".join((raw or "").split()).upper()


@dataclass(frozen=True)
class CandidatoContatoEnderecoData:
    """Value Object imutável e validado de contato e endereço residencial do candidato."""

    telefone_principal_digits: str
    telefone_secundario_digits: str
    cep_digits: str
    logradouro: str
    numero: str
    complemento: str
    bairro: str
    cidade: str
    uf: str

    @property
    def telefone_principal_formatado(self) -> str:
        return format_brazil_phone(self.telefone_principal_digits)

    @property
    def telefone_secundario_formatado(self) -> str:
        return format_brazil_phone(self.telefone_secundario_digits)

    @property
    def cep_formatado(self) -> str:
        return format_brazil_cep(self.cep_digits)


class CandidatoContatoEnderecoValidator:
    """Validador OOP determinístico (SOLID SRP) para novos cadastros e atualizações obrigatórias."""

    @classmethod
    def validate(
        cls,
        *,
        telefone_principal: str,
        telefone_secundario: str = "",
        cep: str,
        logradouro: str,
        numero: str,
        complemento: str = "",
        bairro: str,
        cidade: str,
        uf: str,
    ) -> CandidatoContatoEnderecoData:
        tel_principal = cls._validate_mobile_phone(telefone_principal)
        tel_secundario = cls._validate_secondary_phone(
            telefone_secundario,
            primary_digits=tel_principal,
        )
        cep_clean = cls._validate_cep(cep)
        logradouro_clean = cls._validate_address_part(
            logradouro,
            label="Logradouro (Rua, Avenida ou Localidade)",
            min_len=3,
            max_len=160,
            required=True,
        )
        numero_clean = cls._validate_house_number(numero)
        complemento_clean = cls._validate_address_part(
            complemento,
            label="Complemento",
            min_len=0,
            max_len=120,
            required=False,
        )
        bairro_clean = cls._validate_address_part(
            bairro,
            label="Bairro / Distrito",
            min_len=2,
            max_len=100,
            required=True,
        )
        cidade_clean = cls._validate_address_part(
            cidade,
            label="Cidade / Município",
            min_len=2,
            max_len=120,
            required=True,
        )
        uf_clean = cls._validate_uf(uf)

        return CandidatoContatoEnderecoData(
            telefone_principal_digits=tel_principal,
            telefone_secundario_digits=tel_secundario,
            cep_digits=cep_clean,
            logradouro=logradouro_clean,
            numero=numero_clean,
            complemento=complemento_clean,
            bairro=bairro_clean,
            cidade=cidade_clean,
            uf=uf_clean,
        )

    @staticmethod
    def _validate_mobile_phone(raw: str) -> str:
        digits = only_digits(raw)
        if not digits:
            raise ValueError(
                "Informe seu Celular / WhatsApp principal com DDD no formato (00) 90000-0000."
            )
        if len(digits) != 11:
            raise ValueError(
                "O Celular / WhatsApp principal deve conter 11 dígitos (DDD + número com 9)."
            )
        ddd = digits[:2]
        local = digits[2:]
        if ddd not in VALID_BRAZIL_DDDS:
            raise ValueError(f"O DDD ({ddd}) informado no Celular principal é inválido.")
        if local[0] != "9":
            raise ValueError(
                "O Celular / WhatsApp principal deve iniciar com o dígito 9 após o DDD."
            )
        if local[1:] == local[1] * 8:
            raise ValueError(
                "Informe um número real de Celular / WhatsApp (sequência repetida inválida)."
            )
        return digits

    @staticmethod
    def _validate_secondary_phone(raw: str, *, primary_digits: str) -> str:
        digits = only_digits(raw)
        if not digits:
            return ""
        if len(digits) not in {10, 11}:
            raise ValueError(
                "O Telefone Secundário / Recado deve ter 10 dígitos (fixo) ou 11 dígitos (celular)."
            )
        ddd = digits[:2]
        local = digits[2:]
        if ddd not in VALID_BRAZIL_DDDS:
            raise ValueError(f"O DDD ({ddd}) informado no Telefone Secundário é inválido.")
        if len(digits) == 11 and local[0] != "9":
            raise ValueError(
                "Se o Telefone Secundário tiver 11 dígitos (celular), deve iniciar com 9 "
                "após o DDD."
            )
        if len(digits) == 10 and local[0] not in {"2", "3", "4", "5"}:
            raise ValueError(
                "Telefone fixo de 10 dígitos deve iniciar com 2, 3, 4 ou 5 após o DDD."
            )
        if local == local[0] * len(local):
            raise ValueError("O Telefone Secundário informado contém sequência repetida inválida.")
        if digits == primary_digits:
            raise ValueError(
                "O Telefone Secundário deve ser diferente do Celular / WhatsApp principal."
            )
        return digits

    @staticmethod
    def _validate_cep(raw: str) -> str:
        digits = only_digits(raw)
        if not digits:
            raise ValueError("Informe o CEP do seu endereço residencial no formato 00000-000.")
        if len(digits) != 8 or digits == digits[0] * 8:
            raise ValueError("Informe um CEP válido com 8 dígitos numéricos (ex.: 64230-000).")
        return digits

    @staticmethod
    def _validate_house_number(raw: str) -> str:
        norm = _normalize_upper_text(raw)
        if norm in {"SN", "S N", "SEM NUMERO", "SEM NÚMERO"}:
            norm = "S/N"
        if not norm:
            raise ValueError(
                "Informe o Número do endereço residencial (ou digite S/N caso não possua número)."
            )
        if len(norm) > 20 or not NUMERO_IMOVEL_RE.fullmatch(norm):
            raise ValueError(
                "O Número do endereço deve conter até 20 caracteres alfanuméricos ou S/N."
            )
        return norm

    @staticmethod
    def _validate_address_part(
        raw: str,
        *,
        label: str,
        min_len: int,
        max_len: int,
        required: bool,
    ) -> str:
        norm = _normalize_upper_text(raw)
        if not norm:
            if required:
                raise ValueError(f"O campo {label} é obrigatório.")
            return ""
        if len(norm) < min_len:
            raise ValueError(f"Informe o campo {label} completo (mínimo de {min_len} caracteres).")
        if len(norm) > max_len:
            raise ValueError(f"O campo {label} deve ter no máximo {max_len} caracteres.")
        if not ENDERECO_TEXT_RE.fullmatch(norm):
            raise ValueError(f"O campo {label} contém caracteres não permitidos.")
        return norm

    @staticmethod
    def _validate_uf(raw: str) -> str:
        norm = _normalize_upper_text(raw)
        if norm not in VALID_BRAZIL_UFS:
            raise ValueError("Selecione uma UF (Estado) brasileira válida.")
        return norm
