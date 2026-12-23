"""Inicializa buckets privados S3/MinIO (`s2-docs-private` e `s2-editais-normativos`)."""

from __future__ import annotations

import os
import sys
import urllib.error
import urllib.request

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError


def _provision_private_bucket(s3, endpoint: str, bucket: str) -> None:
    try:
        s3.head_bucket(Bucket=bucket)
        print(f"[minio-init] Bucket '{bucket}' já existe.", flush=True)
    except ClientError:
        print(f"[minio-init] Criando bucket privado '{bucket}'...", flush=True)
        s3.create_bucket(Bucket=bucket)

    try:
        s3.delete_bucket_policy(Bucket=bucket)
    except ClientError:
        pass

    try:
        s3.put_bucket_versioning(
            Bucket=bucket,
            VersioningConfiguration={"Status": "Enabled"},
        )
        print(f"[minio-init] Versionamento ativado em '{bucket}'.", flush=True)
    except ClientError as exc:
        print(f"[minio-init] Aviso de versionamento em '{bucket}': {exc}", flush=True)

    anon_url = f"{endpoint}/{bucket}/"
    try:
        with urllib.request.urlopen(anon_url, timeout=5) as resp:  # noqa: S310
            print(
                f"[minio-init] ERRO CRÍTICO LGPD: '{bucket}' respondeu HTTP {resp.status}!",
                file=sys.stderr,
                flush=True,
            )
            sys.exit(1)
    except urllib.error.HTTPError as err:
        if err.code == 403:
            print(
                f"[minio-init] Verificação LGPD aprovada: '{bucket}' bloqueado (HTTP 403).",
                flush=True,
            )
        else:
            print(
                f"[minio-init] Status inesperado ao testar bloqueio anônimo em '{bucket}': "
                f"HTTP {err.code}",
                file=sys.stderr,
            )
            sys.exit(1)


def main() -> None:
    endpoint = os.environ.get("MINIO_ENDPOINT", "http://minio:9000").rstrip("/")
    access_key = os.environ.get("MINIO_ROOT_USER", "s2minioadmin")
    secret_key = os.environ.get("MINIO_ROOT_PASSWORD", "CHANGE_ME_local_minio_pass_dev_only")
    private_docs_bucket = os.environ.get("PRIVATE_BUCKET_NAME", "s2-docs-private")
    normative_editais_bucket = os.environ.get(
        "AWS_NORMATIVE_EDITAIS_BUCKET_NAME",
        "s2-editais-normativos",
    )

    s3 = boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="us-east-1",
        config=Config(signature_version="s3v4"),
    )

    for bucket in (private_docs_bucket, normative_editais_bucket):
        _provision_private_bucket(s3, endpoint, bucket)


if __name__ == "__main__":
    main()
