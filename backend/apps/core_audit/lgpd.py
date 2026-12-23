"""Utilitários LGPD: CPF, criptografia Fernet, magic bytes de upload e sanitização de logs/diffs."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import uuid
from typing import Any

from cryptography.fernet import Fernet
from django.conf import settings
from django.core.exceptions import ValidationError

SENSITIVE_KEYS = frozenset(
    {
        "cpf",
        "rg",
        "cid",
        "laudo",
        "password",
        "senha",
        "secret",
        "token",
        "authorization",
        "presigned_url",
        "telefone",
        "endereco",
    }
)

ALLOWED_MAGIC_SIGNATURES: tuple[tuple[bytes, str, str], ...] = (
    (b"%PDF-", "application/pdf", "pdf"),
    (b"\x89PNG\r\n\x1a\n", "image/png", "png"),
    (b"\xff\xd8\xff", "image/jpeg", "jpg"),
)


def only_digits(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def validate_cpf_digits(cpf: str) -> str:
    """Valida dígitos verificadores de um CPF e retorna os 11 dígitos limpos."""
    digits = only_digits(cpf)
    if len(digits) != 11 or digits == digits[0] * 11:
        raise ValueError("CPF inválido.")

    for idx in (9, 10):
        total = sum(int(digits[num]) * ((idx + 1) - num) for num in range(idx))
        check = ((total * 10) % 11) % 10
        if check != int(digits[idx]):
            raise ValueError("Dígito verificador de CPF inválido.")
    return digits


def mask_cpf(cpf: str) -> str:
    """Formata CPF para exibição pública/logs conforme LGPD: `***.123.456-**`."""
    digits = only_digits(cpf)
    if len(digits) != 11:
        return "***.***.***-**"
    return f"***.{digits[3:6]}.{digits[6:9]}-**"


def hash_cpf_lookup(cpf: str) -> str:
    """Gera blind-index HMAC-SHA256 para busca/unicidade de CPF sem texto claro no banco."""
    digits = validate_cpf_digits(cpf)
    pepper = getattr(settings, "AUDIT_HMAC_PEPPER", "dev-audit-pepper").encode("utf-8")
    return hmac.new(pepper, f"cpf:{digits}".encode(), hashlib.sha256).hexdigest()


def _get_fernet() -> Fernet:
    raw_key = os.environ.get(
        "LGPD_FIELD_ENCRYPTION_KEY",
        "dev-local-lgpd-encryption-seed-change-in-prod",
    )
    digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
    fernet_key = base64.urlsafe_b64encode(digest)
    return Fernet(fernet_key)


def encrypt_sensitive_text(plaintext: str) -> str:
    if not plaintext:
        return ""
    return _get_fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_sensitive_text(ciphertext: str) -> str:
    if not ciphertext:
        return ""
    return _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")


def compute_sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def validate_upload_magic_bytes(
    content: bytes,
    *,
    max_bytes: int = 10 * 1024 * 1024,
) -> tuple[str, str, str]:
    """Valida tamanho, assinatura binária real (magic bytes) e retorna (mime, ext, sha256)."""
    if not content:
        raise ValidationError("Arquivo vazio não é permitido.")
    if len(content) > max_bytes:
        raise ValidationError(f"Arquivo excede o limite máximo permitido ({max_bytes} bytes).")

    for signature, mime_type, ext in ALLOWED_MAGIC_SIGNATURES:
        if content.startswith(signature):
            if mime_type == "application/pdf" and b"/JS" in content[:65536]:
                raise ValidationError("PDF com JavaScript ativo embutido foi bloqueado.")
            return mime_type, ext, compute_sha256_bytes(content)

    raise ValidationError(
        "Assinatura binária inválida: apenas PDF, PNG e JPEG autênticos são aceitos."
    )


def build_opaque_s3_key(*, certame_id: str, category: str, ext: str) -> str:
    """Gera chave S3 opaca UUIDv4 sem expor CPF ou nome do candidato no caminho."""
    safe_cat = re.sub(r"[^a-z0-9_-]", "", category.lower()) or "doc"
    return f"candidatos/{certame_id}/{safe_cat}/{uuid.uuid4()}.{ext}"


def sanitize_diff_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Remove ou mascara campos PII/segredos antes de gravar em AuditLogEntry ou logs."""
    sanitized: dict[str, Any] = {}
    for key, value in (payload or {}).items():
        lowered = str(key).lower()
        if lowered == "cpf" and isinstance(value, str):
            sanitized[key] = mask_cpf(value)
        elif any(sensitive in lowered for sensitive in SENSITIVE_KEYS):
            sanitized[key] = "[REDACTED_LGPD]"
        elif isinstance(value, dict):
            sanitized[key] = sanitize_diff_payload(value)
        else:
            sanitized[key] = value
    return sanitized
