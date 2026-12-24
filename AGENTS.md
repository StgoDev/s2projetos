# Diretrizes Permanentes do Projeto — s2projetos.com.br

Este repositório contém a plataforma **s2projetos.com.br** (Sistema de Gestão de Concursos Públicos e Processos Seletivos, do edital à convocação).

## Stack Oficial
- **Backend:** Python 3.12 + Django 5 + Django Ninja / DRF + Celery + Redis (`backend/`).
- **Frontend:** Next.js (TypeScript, App Router, SSR/SEO para editais, acessibilidade WCAG 2.1 AA / e-MAG 3.1) (`frontend/`).
- **Persistência & Infra Local:** PostgreSQL 16 (preparado para PgBouncer), MinIO S3 privado (`s2-docs-private`), Mailpit (`docker-compose.yml`).

## Invariantes Inegociáveis de Domínio
1. **Privacidade de Documentos e Laudos (LGPD):** Nenhum documento de candidato (RG/CPF, títulos, laudos médicos PCD, vídeos/fotos de heteroidentificação, recursos) pode residir em bucket público ou diretório estático. Todo acesso ocorre no bucket privado `s2-docs-private` via URL pré-assinada de curta duração (`<= 120s`) gerada após validação RBAC e registrada em auditoria.
2. **Trilha de Auditoria Append-Only:** Toda mutação ou ato administrativo sobre **edital**, **inscrição/isenção**, **nota/correção**, **recurso**, **heteroidentificação/perícia** e **convocação** deve gravar `AuditLogEntry` imutável (`actor_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `occurred_at`, `diff_payload`, `prev_hash`, `entry_hash`). `UPDATE` e `DELETE` na trilha são proibidos.
3. **Proibição de Hard Delete:** Registros auditáveis de certame herdam `SoftArchiveAuditModel`. Nunca execute `DELETE` físico em dados de certame; utilize máquina de estados, arquivamento (`archived_at`) ou rotina formal de anonimização LGPD após expiração do prazo legal de guarda/prescrição.
4. **Idempotência Financeira e Assíncrona:** Webhooks de pagamento (PIX/GRU/Boleto) e tasks Celery devem ser estritamente idempotentes usando `IdempotencyLedger` + bloqueio transacional (`select_for_update()`).
5. **Segregação de Funções (SoD) & Correção às Cegas:** Avaliadores de provas discursivas/títulos/bancas operam apenas sobre identificadores desidentificados (hash/código de prova) até a abertura formal de identificação homologada.
6. **Cobertura Obrigatória de Testes Críticos:** Nenhuma PR/alteração em motor de classificação, cotas, desempate (incluindo prioridade legal de idade >= 60 anos — Estatuto da Pessoa Idosa) ou janelas temporais (`America/Sao_Paulo`) é aceita sem testes automatizados determinísticos.
7. **OOP, Princípios SOLID e Clean Code:** Todo código deve priorizar Orientação a Objetos, os 5 princípios SOLID (`SRP`, `OCP`, `LSP`, `ISP`, `DIP`) e práticas de Código Limpo (coesão alta, contratos enxutos, encapsulamento de regras em classes/serviços de domínio e eliminação de duplicação).
8. **Confirmação Explícita em Toda Ação de Deletar/Remover/Arquivar:** Toda ação de exclusão, remoção ou arquivamento na interface deve sempre perguntar ao usuário se realmente deseja confirmar a operação e exibir claramente os detalhes exatos do item que será apagado/arquivado antes de efetivar a ação.
9. **Feedback Contínuo em Tempo Real (Zero Delay Silencioso):** Toda transição de rota Next.js e toda ação enviada ao backend deve informar imediatamente o usuário (`NavigationFeedbackBar`, `loading.tsx` com `PageLoadingState` e `useAsyncAction`/`AsyncActionButton` mantendo spinner + verbo no gerúndio via `useTransition` até a atualização real da tela, conforme Regra 06).

## Mapa de Customizações Antigravity (`.agents/`)
- **Rules detalhadas:** `.agents/rules/`
- **Skills operacionais:** `edital-versioning`, `lgpd-pii-guard`, `scoring-audit`, `convocation-queue`, `docker-dx` em `.agents/skills/`
- **Subagentes especializados:** `architect-legal`, `backend-django`, `frontend-nextjs`, `qa-security` em `.agents/plugins/s2projetos-agents/agents/`
