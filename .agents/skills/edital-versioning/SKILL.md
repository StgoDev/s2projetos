---
name: edital-versioning
description: >-
  Gerencia o ciclo de vida, versionamento semântico/sequencial, retificações, janelas de cronograma
  e integridade criptográfica (SHA-256) de editais e publicações oficiais na plataforma
  s2projetos.com.br. Use esta skill ao modelar, implementar, revisar ou auditar publicação de
  edital, retificação, aditivo de cronograma, reabertura de prazo ou página pública SSR do edital.
---

# Skill: Versionamento e Retificação de Editais (`edital-versioning`)

## Objetivo
Garantir que todo edital, anexo normativo, comunicado e retificação possua rastreabilidade jurídica integral, histórico imutável de versões e comprovação pública de integridade por hash `SHA-256`.

## Procedimento Obrigatório

### 1. Máquina de Estados da Publicação
Nunca sobrescreva um edital já publicado. Utilize versões imutáveis encadeadas:
- `RASCUNHO` -> `EM_REVISAO_JURIDICA` -> `HOMOLOGADO_PARA_PUBLICACAO` -> `PUBLICADO_VIGENTE` -> `SUPERADO_POR_RETIFICACAO` | `SUSPENSO` | `ANULADO`.
- Segregação de Funções (SoD): o usuário que elabora a versão (`created_by`) não pode ser o mesmo que homologa a publicação (`approved_by`), salvo flag explícita apenas em ambiente `development`.

### 2. Cálculo Canônico de Hash e Metadados da Versão
Ao publicar qualquer versão (`v1`, `v2 - Retificação nº 01`, etc.):
1. Ler os bytes finais do PDF oficial gerado/anexado e calcular `pdf_sha256 = hashlib.sha256(pdf_bytes).hexdigest()`.
2. Persistir o arquivo sem overwrite (`file_overwrite=False`) com chave imutável `editais/{concurso_uuid}/v{numero_sequencial}/{pdf_sha256}.pdf`.
3. Caso a retificação altere **cronograma**, **vagas**, **pesos de prova** ou **critérios de desempate**, gerar um snapshot estruturado JSON dos parâmetros normativos (`normative_config_json`) e seu respectivo `config_sha256`.
4. Gravar `AuditLogEntry` na mesma transação (`action="EDITAL_PUBLISHED"` ou `"EDITAL_RECTIFIED"`) registrando `previous_version_id`, `reason` (fundamentação legal/administrativa), `pdf_sha256` e `diff_payload` das cláusulas/datas alteradas.

### 3. Regras de Cronograma e Janelas de Prazo
- Todas as datas de cronograma devem ser persistidas com timezone explícito (`America/Sao_Paulo`, `USE_TZ=True`).
- Ao retificar uma janela já encerrada ou em andamento (ex.: prorrogação de inscrições ou reabertura de prazo recursal):
  - Preserve o registro histórico da janela original (`superseded_by_id`);
  - Valide via constraint/serviço que `starts_at < ends_at`;
  - Acione revalidação de cache SSR/ISR no frontend (`revalidateTag("edital-{slug}")`) imediatamente após o commit (`transaction.on_commit`).

### 4. Exibição Pública (Transparência & SEO)
Na página pública SSR do certame:
- Exibir em destaque o documento **Consolidado / Vigente** e a linha do tempo completa de todas as retificações anteriores (nunca remover PDFs retificados da listagem histórica).
- Exibir o hash `SHA-256` copiável ao lado de cada PDF para verificação independente por candidatos, Ministério Público e Tribunais de Contas.

## Checklist de Verificação
- [ ] PDF antigo permanece íntegro e acessível como histórico após publicar retificação?
- [ ] `pdf_sha256` bate byte a byte com o arquivo armazenado?
- [ ] `AuditLogEntry` registra quem redigiu, quem homologou, motivo e diff de datas/vagas?
- [ ] Testes cobrem bloqueio de edição direta em versão com status `PUBLICADO_VIGENTE`?
