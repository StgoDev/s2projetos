"""Storage segregado para PDFs normativos de editais (`s2-editais-normativos`).

Mantém separação física total do bucket `s2-docs-private` (documentos/laudos de candidatos - LGPD).
"""

from __future__ import annotations

import boto3
from botocore.client import Config
from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import storages

_MEMORY_FALLBACK_STORE: dict[str, bytes] = {}
_BUCKET_CHECKED = False


def _ensure_normative_bucket_exists() -> None:
    global _BUCKET_CHECKED  # noqa: PLW0603
    if _BUCKET_CHECKED:
        return
    bucket = getattr(settings, "AWS_NORMATIVE_EDITAIS_BUCKET_NAME", "s2-editais-normativos")
    try:
        s3 = boto3.client(
            "s3",
            endpoint_url=settings.AWS_S3_ENDPOINT_URL,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_S3_REGION_NAME,
            config=Config(signature_version="s3v4"),
        )
        try:
            s3.head_bucket(Bucket=bucket)
        except ClientError:
            s3.create_bucket(Bucket=bucket)
        _BUCKET_CHECKED = True
    except (BotoCoreError, ClientError, OSError):
        return


def staging_pdf_key(sha256_hex: str) -> str:
    return f"editais/staging/{sha256_hex.lower()}.pdf"


def versioned_pdf_key(slug: str, versao: int, sha256_hex: str) -> str:
    return f"editais/{slug}/v{versao}/{sha256_hex.lower()}.pdf"


class NormativeStorageUnavailableError(RuntimeError):
    """Indica indisponibilidade ou erro de credencial no storage S3/MinIO normativo."""


def save_normative_pdf(
    *,
    storage_key: str,
    pdf_bytes: bytes,
    strict_s3: bool = False,
) -> str:
    """Persiste PDF normativo sem sobrescrita em `s2-editais-normativos` (+ cópia por hash)."""
    _MEMORY_FALLBACK_STORE[storage_key] = pdf_bytes
    _ensure_normative_bucket_exists()
    try:
        store = storages["editais_normativos"]
        if not store.exists(storage_key):
            store.save(storage_key, ContentFile(pdf_bytes))
    except (BotoCoreError, ClientError, OSError) as exc:
        if strict_s3:
            raise NormativeStorageUnavailableError(
                "Não foi possível gravar o PDF oficial no repositório S3/MinIO "
                "(`s2-editais-normativos`). Verifique se o container `minio` está ativo e com "
                "as mesmas credenciais configuradas no `.env`."
            ) from exc
    return storage_key


def read_normative_pdf_by_sha256(
    *,
    sha256_hex: str,
    preferred_key: str = "",
) -> bytes | None:
    """Lê bytes do PDF normativo a partir da chave oficial ou do staging endereçado por SHA-256."""
    sha_clean = sha256_hex.strip().lower()
    candidate_keys = [k for k in (preferred_key, staging_pdf_key(sha_clean)) if k]

    for key in candidate_keys:
        if key in _MEMORY_FALLBACK_STORE:
            return _MEMORY_FALLBACK_STORE[key]

    _ensure_normative_bucket_exists()
    try:
        store = storages["editais_normativos"]
        for key in candidate_keys:
            if store.exists(key):
                with store.open(key, "rb") as fp:
                    data = fp.read()
                _MEMORY_FALLBACK_STORE[key] = data
                return data
    except (BotoCoreError, ClientError, OSError):
        return None
    return None
