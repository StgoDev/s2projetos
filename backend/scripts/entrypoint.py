"""Entrypoint controlado em Python para desenvolvimento e produção."""

from __future__ import annotations

import os
import subprocess
import sys


def _env_flag(name: str) -> bool:
    return os.environ.get(name, "false").strip().lower() in {"1", "true", "yes", "on"}


def main() -> None:
    if _env_flag("RUN_MINIO_INIT_ON_START"):
        print(
            "[entrypoint] RUN_MINIO_INIT_ON_START=true -> validando buckets privados MinIO...",
            flush=True,
        )
        subprocess.run([sys.executable, "/app/scripts/init_minio_bucket.py"], check=True)

    if _env_flag("RUN_MIGRATIONS_ON_START"):
        print(
            "[entrypoint] RUN_MIGRATIONS_ON_START=true -> executando migrate --noinput...",
            flush=True,
        )
        subprocess.run([sys.executable, "manage.py", "migrate", "--noinput"], check=True)

    if _env_flag("RUN_BOOTSTRAP_ON_START"):
        print(
            "[entrypoint] RUN_BOOTSTRAP_ON_START=true -> garantindo perfis RBAC...",
            flush=True,
        )
        subprocess.run([sys.executable, "manage.py", "bootstrap_producao"], check=True)

    if _env_flag("RUN_SEED_INICIAL_ON_START"):
        print(
            "[entrypoint] RUN_SEED_INICIAL_ON_START=true -> executando seed_inicial...",
            flush=True,
        )
        subprocess.run([sys.executable, "manage.py", "seed_inicial"], check=True)

    if len(sys.argv) <= 1:
        sys.exit(0)

    os.execvp(sys.argv[1], sys.argv[1:])  # noqa: S606


if __name__ == "__main__":
    main()
