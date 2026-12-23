---
name: scoring-audit
description: >-
  Implementa e audita o motor determinístico de pontuação, correção às cegas, anulação de questões
  de gabarito, cálculo de cotas/concorrência concomitante, cascata legal de desempate e geração de
  snapshots reprodutíveis de classificação na s2projetos.com.br. Use esta skill sempre que criar ou
  alterar cálculo de notas, gabaritos, recursos de questão/nota, cotas ou listas de classificação.
---

# Skill: Motor de Notas, Correção às Cegas, Cotas e Snapshots (`scoring-audit`)

## Objetivo
Garantir precisão matemática absoluta, imparcialidade por desidentificação (*blind grading*), aderência legal às regras de cotas e desempate, e reprodutibilidade bit-a-bit das listas de classificação preliminares e definitivas.

## Regras Arquiteturais do Motor

### 1. Precisão Aritmética e Gabarito
- **Proibido `float`:** Toda nota, peso, ponto de questão e nota de corte deve usar `decimal.Decimal` com `QUANTIZE` e modo de arredondamento explícito definido pelo edital (ex.: `ROUND_HALF_UP` com 2 ou 4 casas decimais).
- **Anulação / Alteração de Gabarito pós-recurso:**
  - Questão **anulada**: pontuação atribuída universalmente a todos os candidatos presentes na respectiva prova/caderno, registrando `gabarito_version_id` anterior e novo.
  - Alteração de alternativa correta: reprocessamento integral de todos os cartões-resposta vinculados ao caderno/gabarito base, gerando novo snapshot comparativo.

### 2. Correção às Cegas (Provas Discursivas, Práticas e Títulos)
1. Na etapa de fechamento de presença/malote, gerar um `blind_token` (UUIDv4 ou HMAC opaco armazenado em tabela de custódia segregada `BlindEnvelopeMap`, inacessível ao papel `avaliador_cego`).
2. As views, queries e serializers de correção expõem **exclusivamente** `blind_token`, imagem/texto desidentificado da resposta e espelho de quesitos.
3. Somente após `100%` das notas do lote estarem lançadas e o ato formal `BLIND_ENVELOPE_OPENED` ser assinado pela coordenação da banca (gravando `AuditLogEntry`) o vínculo `blind_token -> inscricao_id` é liberado para consolidação.

### 3. Concorrência Concomitante e Cotas
- Candidatos optantes por vagas reservadas (PCD, Negros/Pretos/Pardos, Indígenas, Quilombolas ou cotas regionais previstas na lei do ente) concorrem **concomitantemente** na Ampla Concorrência (AC) e nas listas reservadas para as quais foram deferidos na perícia/heteroidentificação.
- Candidato cotista aprovado dentro do número de vagas imediatas da **Ampla Concorrência** **não é computado** para efeito de preenchimento das vagas reservadas (liberando a vaga da lista de cota para o próximo cotista habilitado).
- Indeferimento na heteroidentificação ou perícia PCD (após fase recursal): mantém o candidato na AC **apenas** se o edital assim dispuser e não houver decisão fundamentada de eliminação por fraude/má-fé; toda transição exige `AuditLogEntry`.

### 4. Cascata Determinística de Desempate
Implementar o comparador como tupla explícita auditável, respeitando:
1. **Estatuto da Pessoa Idosa (Lei 10.741/2003, Art. 27, parágrafo único):** Candidato com idade `>= 60` anos completos até a data-corte definida no edital tem preferência absoluta como **primeiro critério**, inclusive entre dois idosos conforme regra do edital;
2. Critérios específicos parametrizados na versão vigente do edital (ex.: maior nota em Conhecimentos Específicos -> Língua Portuguesa -> Discursiva -> Títulos -> Maior idade em dias/horas -> Exercício efetivo da função de jurado — Art. 440 do CPP);
3. Persistir no snapshot o campo `tiebreak_trace` indicando exatamente qual critério desempatou candidatos com mesma nota final (ou sinalizando empate técnico residual para sorteio público auditado, se aplicável).

### 5. Snapshots Reprodutíveis de Classificação
- Toda publicação (`RESULTADO_PRELIMINAR`, `RESULTADO_POS_RECURSO`, `RESULTADO_FINAL_HOMOLOGADO`) materializa um `ClassificationSnapshot` imutável contendo:
  - `edital_version_id`, `gabarito_version_id`, `algorithm_version`;
  - Linhas congeladas (`ClassificationSnapshotRow`) com notas por disciplina, nota final, posição AC, posição por cota, situação e `tiebreak_trace`;
  - `snapshot_sha256` calculado sobre a serialização JSON canônica ordenada de todas as linhas.

## Testes Obrigatórios antes de Concluir
- [ ] Empate entre candidato de 61 anos e candidato de 30 anos com maior nota na específica -> idoso vence no 1º critério legal.
- [ ] Candidato cotista em 1º lugar geral -> ocupa vaga AC e não consome vaga da lista reservada.
- [ ] Anulação de questão -> soma universal apenas para candidatos não eliminados por ausência.
- [ ] Reexecutar o motor sobre as mesmas entradas produz exatamente o mesmo `snapshot_sha256`.
