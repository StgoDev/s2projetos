---
name: docker-dx
description: >-
  Sobe, diagnostica, executa migrações controladas, popula seeds locais, roda testes/linters e
  resolve falhas de healthcheck do ambiente Docker de desenvolvimento da s2projetos.com.br (db,
  redis, minio, mailpit, backend, worker e frontend). Use esta skill ao iniciar o ambiente local,
  depurar containers ou validar infraestrutura de desenvolvimento.
---

# Skill: Ambiente Docker & Developer Experience (`docker-dx`)

## Objetivo
Padronizar a operação reprodutível e segura da stack local (`db`, `redis`, `minio`, `minio-init`, `mailpit`, `backend`, `worker`, `frontend`) em Windows (PowerShell) e Linux/macOS/WSL2 (`Makefile` / `scripts/dev.sh`).

## Topologia da Stack Local
- **Redes isoladas:**
  - `s2_edge_net`: `frontend`, `backend`, `minio`, `mailpit`. O `frontend` **não** possui rota de rede direta para PostgreSQL (`db`) nem Redis (`redis`).
  - `s2_data_net`: `db`, `redis`, `minio`, `minio-init`, `mailpit`, `backend`, `worker`.
- **Portas expostas apenas em loopback (`127.0.0.1`):**
  - Frontend Next.js: `http://localhost:3000` (health: `/api/health`)
  - Backend Django/Ninja: `http://localhost:8000` (health: `/api/health/`, docs: `/api/v1/docs`)
  - Mailpit Web UI: `http://localhost:8025` (SMTP interno: `mailpit:1025`)
  - MinIO Console: `http://localhost:9001` | S3 API: `http://localhost:9000` (bucket privado: `s2-docs-private`)
  - PostgreSQL: `127.0.0.1:5432` | Redis: `127.0.0.1:6379`

## Fluxo Padrão de Subida do Zero

### Windows (PowerShell 5.1+)
```powershell
.\scripts\dev.ps1 up
.\scripts\dev.ps1 migrate
.\scripts\dev.ps1 seed
.\scripts\dev.ps1 ps
```

### Linux / macOS / WSL2
```bash
make up
make migrate
make seed
make ps
```

> **Nota sobre Migrações Controladas:** Por padrão `RUN_MIGRATIONS_ON_START=false` no `.env.example` para impedir migrações concorrentes ou acidentais entre `backend` e `worker`. Sempre rode `migrate` explicitamente após criar ou puxar novas migrations.

## Diagnóstico Rápido de Healthchecks

1. **Verificar estado geral:**
   - `docker compose ps` — todos os serviços contínuos (`db`, `redis`, `minio`, `mailpit`, `backend`, `worker`, `frontend`) devem exibir `(healthy)` e `minio-init` deve ter encerrado com `Exited (0)`.
2. **Validar privacidade do bucket MinIO (`s2-docs-private`):**
   - Checar logs do `minio-init`: `docker compose logs minio-init` deve confirmar `Access permission for 's2local/s2-docs-private' is 'none'`.
   - Testar acesso anônimo direto: `curl -i http://localhost:9000/s2-docs-private/` deve retornar `403 Forbidden` (`AccessDenied`).
3. **Falha em `backend` (`unhealthy`):**
   - Testar `curl -i http://localhost:8000/api/health/` — o JSON indica individualmente se a falha está em `database` ou `redis`.
   - Checar `docker compose logs --tail=80 backend`.
4. **Falha em `worker` (`unhealthy`):**
   - Verificar autenticação `CELERY_BROKER_URL` com a mesma senha `REDIS_PASSWORD` do serviço `redis` e inspecionar `docker compose logs --tail=80 worker`.
5. **Executar Testes e Linters nos Containers:**
   - Windows: `.\scripts\dev.ps1 test` e `.\scripts\dev.ps1 lint`
   - Linux/macOS: `make test` e `make lint`
