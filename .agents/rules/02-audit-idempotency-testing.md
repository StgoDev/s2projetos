---
trigger: always_on
---

# Regra 02 — Trilha de Auditoria Append-Only, Idempotência e Testes Críticos

## 1. Trilha de Auditoria Append-Only Obrigatória
Qualquer criação, transição de estado ou alteração envolvendo **Edital**, **Nota/Gabarito**, **Recurso**, **Cotas/Heteroidentificação/PCD** ou **Convocação** deve, na **mesma transação atômica** (`transaction.atomic()`), persistir um `AuditLogEntry` contendo obrigatoriamente:
- `actor_id` e `actor_role` (usuário autenticado ou identificador de worker/sistema);
- `action` (verbo padronizado em UPPER_SNAKE_CASE, ex.: `SCORE_BATCH_PUBLISHED`, `APPEAL_DECIDED`);
- `entity_type` e `entity_id`;
- `occurred_at` (UTC/ISO-8601 com referência oficial `America/Sao_Paulo`);
- `correlation_id` (ID da requisição HTTP ou task Celery);
- `diff_payload` (estado anterior/novo sanitizado sem segredos, mais `sha256` do documento/snapshot quando aplicável);
- `prev_hash` e `entry_hash` (encadeamento criptográfico HMAC-SHA256).

Nenhuma migration, endpoint ou comando administrativo pode executar `UPDATE` ou `DELETE` sobre `core_audit_log_entry`.

## 2. Idempotência em Webhooks de Pagamento e Filas Assíncronas
- **Webhooks financeiros (PIX, Boleto, GRU):**
  1. Validar assinatura criptográfica/mTLS do provedor antes de qualquer parse de negócio.
  2. Extrair chave única determinística do evento (`provider + event_id/txid`) e registrar em `IdempotencyLedger` dentro de `transaction.atomic()` tratando `IntegrityError` como entrega duplicada segura (retornando HTTP `200 OK` sem reprocessar efeitos colaterais).
  3. Bloquear a inscrição/cobrança alvo com `select_for_update()` antes de transicionar `PENDENTE -> PAGA` para evitar corrida entre múltiplos webhooks simultâneos.
- **Tasks Celery:**
  - Toda task deve ser reentrante (`acks_late=True`), receber apenas IDs primitivos (nunca objetos ORM serializados ou PII em texto claro nos argumentos do broker Redis) e verificar o estado atual no banco sob lock antes de emitir e-mails, gerar snapshots ou alterar saldos/vagas.

## 3. Testes Obrigatórios para Regras Críticas de Certame
Toda implementação ou mudança nos módulos abaixo **exige testes automatizados** cobrindo casos felizes, bordas e regressões:
1. **Critérios de Desempate:**
   - Prioridade legal obrigatória de idade igual ou superior a **60 anos** até o último dia de inscrição/data-corte do edital (Art. 27, parágrafo único, Lei 10.741/2003 — Estatuto da Pessoa Idosa) antes dos demais critérios acadêmicos;
   - Cascata configurável por edital (maior nota em conhecimentos específicos, língua portuguesa, prova discursiva, títulos, maior idade em dias exatos, exercício da função de jurado).
2. **Cotas e Concorrência Concomitante:**
   - Ampla concorrência (AC), Pessoa com Deficiência (PCD), Pretos/Pardos/Indígenas/Quilombolas (conforme legislação aplicável ao ente federativo do edital), aprovação simultânea sem consumir cota quando classificado dentro das vagas de AC, e remanejamento na ausência de aprovados na lista reservada.
3. **Janelas de Prazo (`America/Sao_Paulo`):**
   - Abertura no exato segundo inicial (`>= start_at`), fechamento no exato segundo final (`<= end_at`), bloqueio `1ms` antes/depois, prorrogação por retificação de edital e carimbo de protocolo baseado exclusivamente no relógio do servidor (`timezone.now()`), nunca no timestamp enviado pelo cliente.
