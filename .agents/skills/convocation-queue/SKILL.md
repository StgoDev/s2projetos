---
name: convocation-queue
description: >-
  Gerencia filas de convocação, ordem legal de alternância e proporcionalidade entre ampla
  concorrência e cotas, controle de prazos de apresentação, aceite, desistência, reposicionamento
  em fim de fila e exportação auditada para RH na s2projetos.com.br. Use esta skill ao implementar
  ou revisar módulos de homologação, nomeação, convocação, posse ou integração com RH.
---

# Skill: Gestão de Filas de Convocação e Exportação RH (`convocation-queue`)

## Objetivo
Operacionalizar a fase pós-homologação do certame garantindo respeito rigoroso à ordem classificatória homologada (`ClassificationSnapshot` final), alternância e proporcionalidade legal das vagas reservadas, rastreabilidade de prazos decadenciais e entrega segura de dossiês ao RH do órgão contratante.

## Procedimento Operacional

### 1. Pré-Condição Inviolável
- Só é permitido abrir lote de convocação (`ConvocationBatch`) para cargos vinculados a um `ClassificationSnapshot` com status `HOMOLOGADO_DEFINITIVO` e dentro do prazo de validade vigente do certame (original ou prorrogado, salvo cumprimento expresso de decisão judicial registrada com número de processo e anexo).

### 2. Ordem de Chamada (Alternância e Proporcionalidade AC x Cotas)
1. Construir o mapa de distribuição de vagas (`SeatAllocationMap`) por cargo/localidade a partir das frações legais do edital (ex.: AC, PCD, Cotas Étnico-Raciais), documentando a regra matemática de arredondamento prevista no edital/legislação aplicável.
2. Para cada vaga aberta no lote:
   - Determinar a origem da vaga (`AC`, `PCD`, `PPP`, etc.) segundo a sequência de alternância e proporcionalidade;
   - Selecionar o próximo candidato `APTO_AGUARDANDO_CONVOCACAO` da respectiva lista que **ainda não tenha sido nomeado/empossado** pelo mesmo cargo em lista anterior (evitando dupla convocação do candidato aprovado concomitantemente em AC e cota);
   - Se uma lista reservada estiver esgotada, registrar reversão fundamentada da vaga para AC (ou próxima reserva conforme edital) em `AuditLogEntry`.

### 3. Máquina de Estados do Candidato Convocado e Prazos
- Estados controlados (sem *hard delete*):
  `CONVOCADO` -> `NOTIFICADO` -> `DOCUMENTACAO_EM_ANALISE` -> `ACEITO_APTO_POSSE` | `FIM_DE_FILA_SOLICITADO` | `DESISTENTE_FORMAL` | `PRAZO_EXPIRADO_NAO_COMPARECIMENTO` | `INAPTO_EXAME_ADMISSIONAL` | `SUB_JUDICE`.
- **Controle de Prazos:**
  - Calcular `deadline_at` em `America/Sao_Paulo` respeitando calendário oficial do órgão (dias corridos ou dias úteis conforme estatuto do servidor/edital).
  - Disparar notificações transacionais idempotentes via worker Celery (capturadas no Mailpit em dev) registrando `message_id` e timestamp de envio.
  - Desistência formal ou expiração de prazo exige `AuditLogEntry` e só libera a vaga para o próximo candidato da fila mediante ato vinculado de vacância da chamada (`RELEASED_TO_NEXT_CANDIDATE`).
  - Pedido de **Fim de Fila** (quando permitido pelo edital/estatuto): move o candidato para o final da lista de aprovados com novo índice auditado, sem apagar sua classificação original no snapshot homologado.

### 4. Exportação Segura para RH / Órgão Público
- Exportações (CSV/JSON/XML/layout eSocial) só podem ser geradas por usuários com papel `rh_convocacao` vinculados ao órgão do certame.
- O arquivo exportado **nunca** fica em diretório público: é gravado em `s2-docs-private/exports/{batch_uuid}.zip` (ou stream autenticado `Cache-Control: no-store`), com registro de `RH_EXPORT_GENERATED` em `AuditLogEntry` contendo `actor_id`, quantidade de registros e `sha256` do pacote gerado.
- Laudos médicos de perícia do concurso **não** são exportados indiscriminadamente ao RH administrativo, exceto para a junta médica oficial competente (minimização LGPD).

## Checklist de Verificação
- [ ] Candidato aprovado em AC e Cota não é convocado duas vezes?
- [ ] Desistência na vaga reservada convoca o próximo candidato da **mesma lista reservada** (mantendo a proporção legal) antes de reverter para AC?
- [ ] Expiração de prazo depende exclusivamente do relógio do servidor em `America/Sao_Paulo` e possui testes de borda?
- [ ] Exportação RH grava `AuditLogEntry` com `sha256` e usa entrega privada sem cache?
