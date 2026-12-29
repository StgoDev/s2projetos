# s2projetos.com.br — Plataforma de Gestão de Concursos Públicos e Processos Seletivos

Ambiente local reprodutível com **Docker**, fundação **Django + Next.js** e governança de engenharia assistida por IA (**Rules, Skills e Agents para Antigravity**), cobrindo o ciclo completo do edital à convocação com rastreabilidade, segregação de funções e conformidade LGPD.

## Arquitetura Local (Docker)

| Serviço | Tecnologia | Rede(s) | Porta Local (`127.0.0.1`) | Papel |
| :--- | :--- | :--- | :--- | :--- |
| `db` | PostgreSQL 16 (`pgcrypto`, `citext`, `btree_gist`) | `s2_data_net` | `5432` | Banco transacional, constraints, trilha `append-only` e preparo PgBouncer |
| `redis` | Redis 7.4 (AOF + senha) | `s2_data_net` | `6379` | Broker/Result Backend Celery e cache |
| `minio` | MinIO (S3-compatible) | `s2_data_net`, `s2_edge_net` | `9000` (API) / `9001` (UI) | Storage privado (`s2-docs-private`, `anonymous=none`) |
| `minio-init` | MinIO Client (`mc`) | `s2_data_net` | — *(one-shot)* | Provisiona `s2-docs-private`, bloqueia acesso público e ativa versionamento |
| `mailpit` | Mailpit | `s2_data_net`, `s2_edge_net` | `1025` (SMTP) / `8025` (UI) | Captura local de e-mails transacionais e convocações |
| `backend` | Python 3.12 + Django 5 + Ninja/DRF | `s2_data_net`, `s2_edge_net` | `8000` | API REST, RBAC/SoD, auditoria encadeada e healthcheck |
| `worker` | Celery Worker (não-root) | `s2_data_net` | — | Processamento assíncrono idempotente |
| `frontend` | Next.js 15 (TypeScript, App Router) | `s2_edge_net` | `3000` | Portal SSR/SEO de editais (WCAG/e-MAG), Área do Candidato e Painel Administrativo Next.js + API Python Headless (`/gestao`) |

## Painel Administrativo Next.js + API Python Headless (`/gestao`)

Toda a gestão operacional da plataforma funciona em arquitetura **Painel Administrativo Next.js + API Python Headless** (independente do Django Admin tradicional), com sessão isolada via cookie `HttpOnly` (`SameSite=Strict`) mediada por rotas BFF do Next.js, controle de alçada RBAC com Segregação de Funções (SoD) e trilha de auditoria imutável `HMAC-SHA256` (`AuditLogEntry`).

## Subida Rápida do Zero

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

## Governança Antigravity (`.agents/`)
- **Constituição e Rules:** `AGENTS.md` e `.agents/rules/*.md`
- **Skills:** `.agents/skills/{edital-versioning,lgpd-pii-guard,scoring-audit,convocation-queue,docker-dx}/SKILL.md`
- **Subagentes Especializados:** `.agents/plugins/s2projetos-agents/agents/{architect-legal,backend-django,frontend-nextjs,qa-security}.md`
