"""Entrypoint controlado em Python (imune a problemas de CRLF em bind-mounts Windows)."""

from __future__ import annotations

import os
import subprocess
import sys


def main() -> None:
    run_migrations = os.environ.get("RUN_MIGRATIONS_ON_START", "false").strip().lower() in {
        "1",
        "true",
        "yes",
    }
    if run_migrations:
        print(
            "[entrypoint] RUN_MIGRATIONS_ON_START=true -> executando migrate controlado...",
            flush=True,
        )
        subprocess.run([sys.executable, "manage.py", "migrate", "--noinput"], check=True)

    if len(sys.argv) <= 1:
        sys.exit(0)

    os.execvp(sys.argv[1], sys.argv[1:])  # noqa: S606


if __name__ == "__main__":
    main()
