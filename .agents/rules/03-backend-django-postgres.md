---
trigger: glob
globs: "**/backend/**/*.py, **/infra/**/*.sql"
---

# Regra 03 — Padrões Backend (Django, Ninja/DRF, Celery e PostgreSQL)

- **Segregação de Funções (RBAC / SoD):**
  - Nunca confie apenas em `is_staff`. Valide permissões por papel e vínculo explícito ao certame/banca.
  - O autor de uma mudança crítica (ex.: retificação de gabarito ou homologação de resultado final) não pode ser simultaneamente o aprovador quando o fluxo do edital exigir dupla custódia (*four-eyes principle*).
  - **Correção às cegas:** Endpoints consumidos pelo papel `avaliador_cego` jamais devem fazer `JOIN` ou serializar `candidato_id`, `nome`, `cpf` ou `numero_inscricao`; devem expor apenas `blind_evaluation_token` (UUID/hash desidentificado).
- **Integridade no PostgreSQL:**
  - Reforce invariantes no banco com `UniqueConstraint`, `CheckConstraint` (ex.: `nota >= 0 AND nota <= nota_maxima`) e `ExclusionConstraint` (`btree_gist`) para impedir janelas de cronograma conflitantes quando não permitidas.
  - Utilize `Decimal` (`Numeric(10, 4)`) para notas, pesos e valores financeiros — **proibido `float`** em cálculo de pontuação ou arrecadação.
  - **Snapshots de Classificação:** Listas preliminares e definitivas publicadas geram registros imutáveis de *snapshot* (com `sha256` canônico e versão dos parâmetros usados), nunca dependendo de `ORDER BY` volátil recalculado dinamicamente sobre tabelas mutáveis.
- **Compatibilidade PgBouncer:**
  - Mantenha `CONN_MAX_AGE = 0` e `DISABLE_SERVER_SIDE_CURSORS = True` quando operando atrás de PgBouncer em `transaction` mode; evite `LISTEN/NOTIFY` ou variáveis de sessão `SET` fora do escopo de `transaction.atomic()`.
