# 1. Resumo das Fases Executadas

### Fase 1 — Módulo 3: `inscricoes` + Criptografia LGPD & Storage Privado (`s2-docs-private`)
- [`backend/apps/core_audit/lgpd.py`](../backend/apps/core_audit/lgpd.py): Blind-index `HMAC-SHA256` para unicidade de CPF sem texto claro, criptografia autenticada `Fernet` para campos pessoais/médicos, validação de *magic bytes* (`PDF`, `PNG`, `JPEG` + bloqueio de executáveis e PDFs com `/JS` embutido) e chaves S3 opacas (`UUIDv4`).
- [`backend/apps/inscricoes/models.py`](../backend/apps/inscricoes/models.py), [`backend/apps/inscricoes/tasks.py`](../backend/apps/inscricoes/tasks.py) e [`backend/apps/inscricoes/api.py`](../backend/apps/inscricoes/api.py):
  - `CandidatoProfile` com descriptografia restrita por RBAC e rotina transacional `anonimizar_pos_retencao_legal` (sem *hard delete*);
  - `Inscricao` validada contra janela `EtapaCronograma` pelo relógio do servidor (`America/Sao_Paulo`), `SolicitacaoIsencao`, `AtendimentoEspecializado` e task Celery reentrante `emitir_cci_inscricao_task`;
  - `DocumentoCandidato` com guarda anti-IDOR, segregação de acesso a laudos sensíveis (`PERICIA_PCD`, `COMISSAO_COTAS`, `AUDITOR_CONTROLE_INTERNO` ou titular) e trilha `DOCUMENT_ACCESSED` ao gerar URL pré-assinada (`<= 120s`).

### Fase 2 — Módulo 4: `financeiro` (Conciliação Idempotente)
- [`backend/apps/financeiro/models.py`](../backend/apps/financeiro/models.py) e [`backend/apps/financeiro/api.py`](../backend/apps/financeiro/api.py): `Cobranca`, `TransacaoGateway`, `SolicitacaoEstorno`, verificação criptográfica `HMAC-SHA256` (`X-Webhook-Signature`), `IdempotencyLedger` + `select_for_update()` transacionando `AGUARDANDO_PAGAMENTO -> CONFIRMADA` sem duplicidade e relatório financeiro segregado por certame em `Decimal`.

### Fase 3 — Módulo 5: `avaliacao` (Correção às Cegas, Cotas, Desempate e Snapshots)
- [`backend/apps/avaliacao/models.py`](../backend/apps/avaliacao/models.py), [`backend/apps/avaliacao/engine.py`](../backend/apps/avaliacao/engine.py) e [`backend/apps/avaliacao/api.py`](../backend/apps/avaliacao/api.py):
  - `GabaritoOficial` versionado e imutável (com pontuação universal em questões anuladas apenas para candidatos presentes);
  - `BlindEnvelopeMap` + `AvaliacaoCegaItem` (visão da banca restrita a `codigo_anonimo`) e abertura formal `abrir_envelopes_cegos_cargo` com Segregação de Funções (`BLIND_ENVELOPE_OPENED`);
  - `ParecerComissaoEspecial` (Heteroidentificação e Biopsicossocial PcD);
  - Motor determinístico `gerar_snapshot_classificacao` em `Decimal` (`ROUND_HALF_UP`), prioridade primária do **Estatuto da Pessoa Idosa (`>= 60` anos)**, concorrência concomitante (cotista aprovado nas vagas imediatas da AC **não consome** vaga reservada) e `ClassificationSnapshot` imutável com `snapshot_sha256` reprodutível bit a bit.

### Fase 4 — Módulo 6: `recursos` (Janela Temporal Rígida & Relatoria Desidentificada)
- [`backend/apps/recursos/models.py`](../backend/apps/recursos/models.py) e [`backend/apps/recursos/api.py`](../backend/apps/recursos/api.py): `RecursoAdministrativo` com bloqueio exato de milissegundo fora da janela oficial, protocolo único, `codigo_anonimo_recurso` para relatoria cega e julgamento fundamentado (`DEFERIDO`, `DEFERIDO_PARCIAL`, `INDEFERIDO`) gravando `AuditLogEntry`.

### Fase 5 — Módulo 7: `convocacao` (Alternância Proporcional & Dossiê RH Privado)
- [`backend/apps/convocacao/models.py`](../backend/apps/convocacao/models.py) e [`backend/apps/convocacao/api.py`](../backend/apps/convocacao/api.py): `LoteConvocacao` exigindo *snapshot* `HOMOLOGADO_DEFINITIVO`, ordem proporcional AC/PPP/PcD sem dupla convocação de candidato já chamado na AC, substituição na **mesma lista reservada** em caso de desistência, reposicionamento auditado em `FIM_DE_FILA` e `exportar_dossie_rh_privado` exclusivo para `RH_ORGAO` com hash `SHA-256` em `s2-docs-private`.

### Fase 6 — Roteadores API v1 + Portal Next.js (SSR/SEO & WCAG 2.1 AA / e-MAG 3.1)
- Backend API unificada em [`backend/config/urls.py`](../backend/config/urls.py) e detalhes SSR de edital em [`backend/apps/editais/api.py`](../backend/apps/editais/api.py).
- Frontend Next.js:
  - [`frontend/src/app/globals.css`](../frontend/src/app/globals.css) e [`frontend/src/app/layout.tsx`](../frontend/src/app/layout.tsx): contraste AA, anel `:focus-visible`, links de salto e-MAG (`#conteudo-principal` e `#rodape-institucional`) e navegação semântica;
  - [`frontend/src/app/page.tsx`](../frontend/src/app/page.tsx) e [`frontend/src/app/editais/[slug]/page.tsx`](../frontend/src/app/editais/%5Bslug%5D/page.tsx): SSR consumindo a API interna do Django, JSON-LD `GovernmentService`, quadro de cargos/taxas, cronograma oficial `America/Sao_Paulo` e linha do tempo de retificações com `SHA-256`;
  - [`frontend/src/app/candidato/page.tsx`](../frontend/src/app/candidato/page.tsx), [`frontend/src/app/gestao/page.tsx`](../frontend/src/app/gestao/page.tsx), [`frontend/src/app/gestao/correcao-cega/page.tsx`](../frontend/src/app/gestao/correcao-cega/page.tsx) e [`frontend/src/middleware.ts`](../frontend/src/middleware.ts): gestão interna unificada, zero vazamento de PII no painel cego e `Cache-Control: no-store` forçado nas áreas autenticadas.

---

### Fase 7 — Fluxo "PDF-First" de Cadastro de Editais & Baseline Real (`PMBL-002-2026`)
- [`backend/apps/editais/pdf_extractor.py`](../backend/apps/editais/pdf_extractor.py) e [`backend/apps/editais/storage.py`](../backend/apps/editais/storage.py): ingestão local determinística com `pypdf`, cálculo automático de `SHA-256`, bucket segregado `s2-editais-normativos` (isolado fisicamente do cofre de candidatos `s2-docs-private`), extração automática de órgão/CNPJ/UF, regras de boleto/PIX, quadro multi-cargo (`ANEXO I` + `ANEXO II`) e cronograma físico com detecção de anomalias de datas.
- [`frontend/src/app/gestao/editais/GestaoEditaisClient.tsx`](../frontend/src/app/gestao/editais/GestaoEditaisClient.tsx): Assistente Split-View com o PDF ao vivo ao lado do formulário, cadastro rápido inline de novo Órgão Contratante, múltiplos cargos, cronograma editável e conferência do PDF para homologação pelo `HOMOLOGADOR`.

---

# 2. Verificação Final Executada nos Containers

- **Migrações & Seed:** Todas as migrações aplicadas e [`backend/apps/core_audit/management/commands/seed_inicial.py`](../backend/apps/core_audit/management/commands/seed_inicial.py) parametrizado com o **Edital nº 002/2026 — Prefeitura Municipal de Buriti dos Lopes - PI** (`PMBL-002-2026`, `9` cargos de Professor, pagamento exclusivo via `BOLETO` e `INSCRICOES_ABERTAS`).
- **Testes Backend (`pytest`):** Suíte completa incluindo [`test_pdf_first_buriti_dos_lopes.py`](../backend/apps/editais/tests/test_pdf_first_buriti_dos_lopes.py), [`test_core_audit_lgpd.py`](../backend/apps/core_audit/tests/test_core_audit_lgpd.py), [`test_editais_and_audit.py`](../backend/apps/editais/tests/test_editais_and_audit.py), [`test_inscricoes_financeiro_recursos.py`](../backend/apps/inscricoes/tests/test_inscricoes_financeiro_recursos.py), [`test_candidato_portal_api.py`](../backend/apps/inscricoes/tests/test_candidato_portal_api.py), [`test_gestao_headless_apis.py`](../backend/apps/accounts/tests/test_gestao_headless_apis.py) e [`test_scoring_cotas_convocacao.py`](../backend/apps/avaliacao/tests/test_scoring_cotas_convocacao.py).
- **Qualidade Estática & Acessibilidade:** `ruff check .`, `tsc --noEmit`, `next lint` e [`frontend/tests/accessibility-contract.test.mjs`](../frontend/tests/accessibility-contract.test.mjs).
- **Endereços Locais de Desenvolvimento:**
  - Portal Público SSR: `http://localhost:3000` e `http://localhost:3000/editais/pmbl-pi-edital-002-2026`
  - Área do Candidato / Gestão Interna (Restrita): `http://localhost:3000/candidato`, `http://localhost:3000/gestao` e `http://localhost:3000/gestao/editais`
  - API & Documentação OpenAPI (Swagger): `http://localhost:8002/api/v1/docs` e `http://localhost:8002/health` *(ou porta `8000` conforme `BACKEND_HOST_PORT` no `.env`)*
  - MinIO Console (`s2-docs-private` e `s2-editais-normativos`) e Mailpit: `http://localhost:9001` e `http://localhost:8025`
