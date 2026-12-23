# Guia de Implementação e Operação — Sistema de Gestão de Concursos e Seletivos (s2projetos.com.br)

Este documento consolida o plano técnico, a arquitetura de referência e o roteiro prático para construir, testar e colocar em operação o sistema da **s2projetos.com.br**, cobrindo todo o ciclo de vida do certame (do Edital à Convocação) com aderência às legislações brasileiras (Constituição Federal art. 37, LGPD — Lei nº 13.709/2018, Lei de Acessibilidade/PcD, Estatuto da Pessoa Idosa, Ações Afirmativas/Cotas e Lei nº 14.133/2021).

---

## 1. Visão Geral da Arquitetura e Stack

| Camada | Tecnologia | Papel no Sistema |
| :--- | :--- | :--- |
| **Backend / API** | Python 3.12 + Django 5 (DRF + Django Ninja) | Regras de negócio, RBAC/SoD, auditoria encadeada, máquinas de estado e painel administrativo. |
| **Workers Assíncronos** | Celery + Redis | Geração de PDFs com hash SHA-256, conciliação PIX/boleto, e-mails e importação de gabaritos. |
| **Frontend** | Next.js 15 (TypeScript, App Router) | Portal público do candidato (SSR/SEO para editais, WCAG 2.1 AA / e-MAG 3.1) e painel da banca. |
| **Banco de Dados** | PostgreSQL 16 (preparado para PgBouncer) | Integridade ACID, constraints, JSONB para formulários/regras dinâmicas e trilha de auditoria. |
| **Storage de Arquivos** | MinIO (dev) / S3 compatível (prod) | Armazenamento privado (`s2-docs-private`) de documentos, recursos e laudos médicos. |
| **E-mail Local** | Mailpit (dev) | Captura e inspeção local de notificações, protocolos e convocações. |

---

## 2. Pré-requisitos e Como Fazer o Sistema Rodar (Docker)

### 2.1. Pré-requisitos
- Docker e Docker Compose v2 instalados.
- Git e Make (no Windows, utilize `.\scripts\dev.ps1`).
- Portas locais livres em `127.0.0.1`: `3000` (Next.js), `8000` (Django), `5432` (PostgreSQL), `6379` (Redis), `9000`/`9001` (MinIO) e `1025`/`8025` (Mailpit).

### 2.2. Subindo o Ambiente do Zero

1. **Configure as variáveis de ambiente:**
   ```bash
   cp .env.example .env
   # No PowerShell: Copy-Item .env.example .env
   ```
   *(Revise as credenciais locais de banco, Redis e MinIO no `.env` antes de subir.)*

2. **Construa e inicie os serviços:**
   ```bash
   docker compose up --build -d
   # Ou: .\scripts\dev.ps1 up
   ```

3. **Execute as migrações do banco e crie o superusuário inicial:**
   ```bash
   docker compose exec backend python manage.py migrate
   docker compose exec backend python manage.py createsuperuser
   ```

4. **Carregue dados iniciais de teste (papéis RBAC, órgão e certame rascunho sem PII):**
   ```bash
   docker compose exec backend python manage.py seed_inicial
   ```

5. **Validação de Saúde dos Serviços:**
   - **API / Backend Health:** `http://localhost:8000/health` e `http://localhost:8000/api/health/` (Admin em `/admin/`, OpenAPI em `/api/v1/docs`)
   - **Portal do Candidato (Frontend):** `http://localhost:3000` (Health em `http://localhost:3000/api/health`)
   - **Console do MinIO (Bucket privado):** `http://localhost:9001` (confirmar que o bucket `s2-docs-private` existe e está com política `private` / `anonymous=none`)
   - **Mailpit (E-mails enviados):** `http://localhost:8025`
   - **Logs em tempo real:** `docker compose logs -f backend worker frontend`

---

## 3. Estrutura Modular do Backend Django

O backend está organizado em apps independentes dentro de `backend/apps/` para garantir segregação de responsabilidades e manutenção previsível:

```text
backend/apps/
├── core_audit/        # Logs append-only, hashes HMAC-SHA256, idempotência e utilitários LGPD
├── accounts/          # Perfis RBAC, escopo por certame/órgão, segregação de funções (SoD) e MFA
├── editais/           # Órgãos, certames, cargos, reservas de vagas/cotas, cronogramas e retificações
├── inscricoes/        # Formulário dinâmico, uploads privados, isenção e atendimento PcD
├── financeiro/        # Cobranças PIX/boleto/GRU, webhooks idempotentes e estornos
├── avaliacao/         # Gabaritos, correção às cegas, heteroidentificação/PcD e snapshots
├── recursos/          # Interposição em janela rígida, pareceres da banca e republicações
└── convocacao/        # Listas de chamada alternadas AC/cotas, prazos e dossiê para RH
```

---

## 4. Guia de Criação dos Módulos (Passo a Passo)

### Módulo 1: `core_audit` e `accounts` (Fundação Legal e Segurança)
- **Objetivo:** Blindar o sistema desde o primeiro commit com auditoria encadeada e controle de acesso.
- **Entregas:**
  - Modelo `AuditLogEntry` (`AuditLog`) *append-only* (proibido `UPDATE` ou `DELETE`): `actor_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `before_hash`, `after_hash`, `prev_hash`, `entry_hash`, `ip_address`, `occurred_at`.
  - Base abstrata `SoftArchiveAuditModel` (proibido *hard delete* em registros de certame).
  - Perfis RBAC com Segregação de Funções (SoD): `CANDIDATO`, `AVALIADOR` (às cegas), `COMISSAO_COTAS`, `PERICIA_PCD`, `GESTOR_EDITAL`, `HOMOLOGADOR`, `FINANCEIRO`, `RH_ORGAO` e `AUDITOR_CONTROLE_INTERNO`.
  - Utilitários LGPD: mascaramento de CPF (`***.123.456-**`), sanitização de diffs/logs e retenção/anonimização controlada.

### Módulo 2: `editais` (Versionamento e Regras do Certame)
- **Objetivo:** Gerenciar o ciclo de vida do edital, cronograma oficial e retificações imutáveis.
- **Entregas:**
  - Entidades: `OrgaoContratante`, `Certame`, `Cargo`, `ReservaVaga`, `EtapaCronograma`, `Retificacao`.
  - Máquina de estados auditada: `RASCUNHO -> PUBLICADO -> INSCRICOES_ABERTAS -> EM_AVALIACAO -> HOMOLOGADO -> EM_CONVOCACAO -> ENCERRADO` (além de `SUSPENSO` / `ANULADO`).
  - Integridade criptográfica: exigência de hash `SHA-256` em todo PDF de edital ou retificação publicada.
  - Configuração declarativa em `JSONB` para critérios de desempate (iniciando obrigatoriamente pelo Estatuto da Pessoa Idosa `>= 60` anos) e pesos de prova.

### Módulo 3: `inscricoes` (Portal do Candidato e Uploads Seguros)
- Validação estrita de CPF, unicidade de inscrição conforme regras do edital e trava de janela temporal no servidor (`America/Sao_Paulo`).
- Fluxo de isenção de taxa e atendimento especializado/PcD (`PENDENTE`, `DEFERIDO`, `INDEFERIDO`) com fase recursal.
- Upload privado em `s2-docs-private` com chave UUIDv4 opaca, validação de *magic bytes*, hash `SHA-256` e URL pré-assinada `<= 120s`.
- Emissão assíncrona do Cartão de Confirmação de Inscrição (CCI) via Celery.

### Módulo 4: `financeiro` (Conciliação Idempotente)
- Entidades previstas: `Cobranca`, `TransacaoGateway`, `SolicitacaoEstorno`.
- Webhooks protegidos por assinatura/mTLS + `IdempotencyLedger` + `select_for_update()` dentro de `transaction.atomic()`.

### Módulo 5: `avaliacao` (Correção às Cegas, Cotas e Motor de Classificação)
- Desidentificação por `codigo_anonimo` (`blind_token`) segregado da identidade do candidato até abertura formal auditada.
- Motor em `Decimal` (proibido `float`), concorrência concomitante AC/cotas e `ClassificationSnapshot` imutável com `snapshot_sha256`.

### Módulo 6: `recursos` (Contraditório e Ampla Defesa)
- Trava rígida de janela temporal pelo relógio do servidor (`timezone.now()`), protocolo único, anexo privado opcional, distribuição cega ou nominal conforme etapa e histórico de pareceres (`DEFERIDO`, `INDEFERIDO`, `DEFERIDO_PARCIAL`).

### Módulo 7: `convocacao` (Fechamento do Ciclo até o RH)
- Ordem automática de alternância e proporcionalidade entre Ampla Concorrência e reservas legais.
- Estados: `CONVOCADO`, `ACEITO_EM_CONFERENCIA`, `APTO_POSSE`, `DESISTENTE`, `FIM_DE_FILA`, `ELIMINADO_PRAZO`, `SUB_JUDICE`.
- Exportação auditada e privada para o RH do órgão contratante.

---

## 5. Checklist de Qualidade e Testes Antes de Produção
- [ ] **Testes Unitários (`pytest`):** 100% das fórmulas de nota, desempate (Estatuto do Idoso + cascata), cotas, janelas de prazo e alternância de convocação.
- [ ] **Testes de Concorrência:** Múltiplos envios simultâneos de inscrição e entregas duplicadas de webhooks financeiros.
- [ ] **Testes E2E (Playwright):** Cadastro -> inscrição -> upload privado -> pagamento mock -> recurso -> consulta de resultado.
- [ ] **Auditoria de Segurança:** Proteção contra IDOR, política `anonymous=none` em `s2-docs-private`, varredura ClamAV e cabeçalhos CORS/CSRF/`Cache-Control: no-store`.
- [ ] **Acessibilidade:** Navegação por teclado, leitores de tela e contraste WCAG 2.1 AA / e-MAG 3.1.
- [ ] **Backup e Restauração:** Teste periódico de `pg_dump` / `pg_restore` e versionamento de objetos no storage S3.
