#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${REPO_ROOT}"

ACTION="${1:-help}"
SERVICE="${2:-}"

case "${ACTION}" in
  up)
    if [[ ! -f .env ]]; then
      cp .env.example .env
      echo "[dev.sh] Arquivo .env criado a partir de .env.example."
    fi
    docker compose up -d --build
    docker compose ps
    ;;
  down)
    docker compose down --remove-orphans
    ;;
  ps)
    docker compose ps
    ;;
  logs)
    if [[ -n "${SERVICE}" ]]; then
      docker compose logs -f "${SERVICE}"
    else
      docker compose logs -f
    fi
    ;;
  migrate)
    docker compose exec backend python manage.py migrate --noinput
    ;;
  makemigrations)
    docker compose exec backend python manage.py makemigrations
    ;;
  seed)
    docker compose exec backend python manage.py seed_inicial
    ;;
  test)
    docker compose exec backend pytest
    docker compose exec frontend npm run test
    ;;
  lint)
    docker compose exec backend ruff check .
    docker compose exec frontend npm run lint
    ;;
  *)
    echo "Uso: ./scripts/dev.sh {up|down|ps|logs|migrate|makemigrations|seed|test|lint} [servico]"
    ;;
esac
