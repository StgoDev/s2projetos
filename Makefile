# ==============================================================================
# Makefile — DX Local s2projetos.com.br
# No Windows sem GNU Make, utilize: .\scripts\dev.ps1 <comando>
# ==============================================================================

COMPOSE ?= docker compose

.PHONY: help env up down ps logs migrate makemigrations seed test lint shell

help:
	@echo "Comandos disponiveis (s2projetos.com.br):"
	@echo "  make up        - Garante .env, constroi imagens e sobe todos os servicos em background"
	@echo "  make down      - Para e remove containers da stack (preserva volumes)"
	@echo "  make ps        - Exibe status e healthchecks dos containers"
	@echo "  make logs      - Acompanha logs em tempo real (use SERVICE=backend para filtrar)"
	@echo "  make migrate   - Executa migracoes do Django de forma controlada"
	@echo "  make seed      - Popula papeis RBAC e dados minimos de desenvolvimento sem PII real"
	@echo "  make test      - Executa suites de testes do backend (pytest) e frontend"
	@echo "  make lint      - Executa linters de codigo e acessibilidade (ruff + next lint)"

env:
	@test -f .env || (cp .env.example .env && echo "[env] .env criado a partir de .env.example")

up: env
	$(COMPOSE) up -d --build

down:
	$(COMPOSE) down --remove-orphans

ps:
	$(COMPOSE) ps

logs:
	$(COMPOSE) logs -f $(SERVICE)

migrate:
	$(COMPOSE) exec backend python manage.py migrate --noinput

makemigrations:
	$(COMPOSE) exec backend python manage.py makemigrations

seed:
	$(COMPOSE) exec backend python manage.py seed_inicial

test:
	$(COMPOSE) exec backend pytest
	$(COMPOSE) exec frontend npm run test

lint:
	$(COMPOSE) exec backend ruff check .
	$(COMPOSE) exec frontend npm run lint
