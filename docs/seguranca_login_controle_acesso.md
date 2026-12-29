# Arquitetura de Login, Sessão e Controle de Acesso — Área do Candidato vs. Gestão Interna

A **Área do Candidato (`/candidato`)** e a **Gestão Interna (`/gestao`)** são tratadas como **dois domínios de segurança completamente separados**, tanto no navegador (cookies distintos) quanto na criptografia e nas permissões do backend Python.

---

## Visão Geral do Isolamento de Domínios

```mermaid
flowchart LR
    subgraph DominioCandidato["Dominio Publico / Candidato (/candidato)"]
        CandUI["Next.js /candidato"]
        CandBFF["BFF /api/candidato/* (Cookie: s2_candidato_session)"]
        CandAuth["Python CandidatoBearerAuth (Salt: candidato.session.v1)"]
        CandUI --> CandBFF --> CandAuth
    end

    subgraph DominioGestao["Dominio Administrativo Restrito (/gestao)"]
        StaffUI["Next.js /gestao"]
        StaffBFF["BFF /api/gestao/* (Cookie: s2_staff_session SameSite=Strict)"]
        StaffAuth["Python StaffBearerAuth + RBAC/SoD (Salt: staff.session.v1)"]
        StaffUI --> StaffBFF --> StaffAuth
    end

    PG[("PostgreSQL 16 + AuditLogEntry HMAC-SHA256")]
    CandAuth -->|"Filtro Anti-IDOR (candidato=request.auth)"| PG
    StaffAuth -->|"Valida RoleAssignment + Dupla Custodia"| PG
```

---

## 1. Comparativo Direto: Login e Sessão

| Camada | Área do Candidato (`/candidato`) | Gestão Interna (`/gestao`) |
| :--- | :--- | :--- |
| **Quem acessa** | Concursandos / alunos inscritos | Equipe interna, banca, perícia, RH do órgão e auditoria |
| **Credencial de entrada** | **CPF** (com máscara automática) ou **e-mail** + senha | **Usuário corporativo** (ex.: `gestor.edital`) ou **e-mail** + senha |
| **Auto-cadastro público?** | **Sim** (`/candidato` permite criar cadastro) | **Não** (não existe auto-cadastro; contas e papéis são provisionados internamente em `RoleAssignment`) |
| **Cookie no Navegador** | `s2_candidato_session` (`HttpOnly`, `SameSite=Lax`) | `s2_staff_session` (`HttpOnly`, `SameSite=Strict`) |
| **Sal Criptográfico no Python** | `s2projetos.candidato.session.v1` ([`backend/apps/inscricoes/auth.py`](../backend/apps/inscricoes/auth.py)) | `s2projetos.staff.session.v1` ([`backend/apps/accounts/auth.py`](../backend/apps/accounts/auth.py)) |

> **Consequência prática:** os tokens são assinados com chaves/sais diferentes. Um token de candidato **é matematicamente inválido** nas rotas `/api/v1/gestao/*` (e vice-versa). Além disso, como os nomes dos cookies são independentes, é possível manter um candidato logado em `/candidato` e um operador interno logado em `/gestao` no mesmo navegador sem conflito nem cruzamento de sessão.

---

## 2. Bloqueio Cruzado (Candidato Nunca Entra na Gestão)

1. Quando o candidato realiza seu cadastro público, o sistema atribui a ele exclusivamente o papel `CANDIDATO` na tabela `RoleAssignment` ([`backend/apps/accounts/models.py`](../backend/apps/accounts/models.py)).
2. Se esse candidato descobrir o endereço `/gestao/login` e tentar entrar com seu e-mail e senha reais, o endpoint `autenticar_operador_gestao` ([`backend/apps/accounts/api.py`](../backend/apps/accounts/api.py)) executa `.exclude(role=SystemRole.CANDIDATO)` e **rejeita o login com `HTTP 403 Forbidden`** (*"Acesso bloqueado: esta conta não possui papel administrativo ativo (RBAC)"*).

---

## 3. Como o Controle de Acesso Funciona Dentro de Cada Área

### A) Na Área do Candidato — Isolamento Horizontal (Anti-IDOR)
Todo candidato possui o papel `CANDIDATO`, mas **só enxerga e opera sobre os próprios registros**:
- Ao consultar inscrições e cobranças (`GET /api/v1/inscricoes/me` em [`backend/apps/inscricoes/api.py`](../backend/apps/inscricoes/api.py)), o backend ignora qualquer ID externo e filtra diretamente pelo titular do token assinado (`candidato=request.auth`).
- Ao acessar documentos privados no bucket `s2-docs-private`, o método `gerar_url_acesso_auditado` ([`backend/apps/inscricoes/models.py`](../backend/apps/inscricoes/models.py)) bloqueia qualquer tentativa de leitura de arquivos pertencentes a outro CPF (`HTTP 403`).

### B) Na Gestão Interna — RBAC por Papel + Segregação de Funções (SoD)
Estar autenticado em `/gestao` **não concede acesso irrestrito**. Tanto o menu lateral ([`frontend/src/app/gestao/layout.tsx`](../frontend/src/app/gestao/layout.tsx)) quanto cada endpoint Python (`require_staff_roles` + `assert_segregation_of_duties`) aplicam **Segregação de Funções**:

| Papel RBAC (`SystemRole`) | Escopo Permitido | Bloqueios Explícitos (SoD / LGPD) |
| :--- | :--- | :--- |
| **`GESTOR_EDITAL`** | Elabora rascunhos de editais, cargos e cronogramas; julga isenções; gera malotes cegos. | Bloqueado (`403`) ao tentar homologar/publicar o próprio edital ou abrir laudos médicos PcD. |
| **`HOMOLOGADOR`** | Aprova publicações/retificações em **dupla custódia**, abre envelopes cegos e gera *snapshots* de classificação. | Bloqueado (`403`) se tentar homologar ato elaborado por ele mesmo (`elaborado_por_id != actor_id`). |
| **`AVALIADOR`** | Acessa `/gestao/correcao-cega` e relatoria cega de recursos (`codigo_anonimo`). | Sem acesso a nome, CPF, protocolo nominal, inscrições ou financeiro (`403`). |
| **`PERICIA_PCD` / `COMISSAO_COTAS`** | Emitem pareceres em `/gestao/comissoes` e geram URL temporária (`<= 120s`) de laudos/mídias sensíveis. | Toda abertura de documento sensível grava `DOCUMENT_ACCESSED` na trilha `AuditLogEntry`. |
| **`FINANCEIRO`** | Acompanha arrecadação e conciliação PIX/Boleto/GRU por certame. | Sem permissão para alterar editais, gabaritos, notas ou convocações. |
| **`RH_ORGAO`** | Abre lotes de convocação pós-homologação, registra posse/desistência/fim de fila e exporta dossiê privado RH. | Exige `ClassificationSnapshot` com status `HOMOLOGADO_DEFINITIVO`; exportação não expõe laudos clínicos. |
| **`AUDITOR_CONTROLE_INTERNO`** | Leitura transversal de conformidade e verificação matemática da cadeia `HMAC-SHA256` (do primeiro ao último registro encadeado). | Perfil estritamente fiscalizatório (somente leitura, sem poder criar ou alterar atos do certame). |

---

## 4. Proteções de Navegador, Cache e Auditoria (LGPD)

- **Zero `localStorage` / `sessionStorage`:** nenhum token de sessão, CPF ou dado sensível é persistido em armazenamento acessível a JavaScript no navegador (proteção contra exfiltração por XSS).
- **Zero Cache em Páginas Privadas:** o [`frontend/src/middleware.ts`](../frontend/src/middleware.ts) força `Cache-Control: private, no-store, max-age=0` e `Pragma: no-cache` em `/candidato/**`, `/gestao/**`, `/api/candidato/**` e `/api/gestao/**`, impedindo retenção de dados em computadores públicos ou proxies.
- **Rastreabilidade Imutável:** cadastros, logins (`CANDIDATE_AUTHENTICATED`, `STAFF_AUTHENTICATED`), inscrições, leituras de laudos (`DOCUMENT_ACCESSED`), homologações e convocações são gravados em `AuditLogEntry` (*append-only*) encadeados por `HMAC-SHA256`.
