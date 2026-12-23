---
name: lgpd-pii-guard
description: >-
  Audita e implementa controles de proteção de dados pessoais e dados pessoais sensíveis (LGPD —
  Lei 13.709/2018) na s2projetos.com.br, incluindo revisão de logs, mascaramento de CPF/PII,
  armazenamento privado de laudos PCD e mídias de heteroidentificação, retenção legal e
  anonimização. Use esta skill ao criar modelos de candidato, uploads S3/MinIO, serializadores,
  logs, relatórios públicos ou rotinas de retenção/anonimização.
---

# Skill: Guardião LGPD & Proteção de PII/Dados Sensíveis (`lgpd-pii-guard`)

## Objetivo
Assegurar conformidade estrita com a LGPD (Arts. 6º, 7º, 11, 16 e 46), equilibrando o princípio constitucional da **publicidade dos concursos públicos** (Art. 37, CF/88) com a **proteção de dados sensíveis** (saúde/PCD, origem racial/heteroidentificação, hipossuficiência/CadÚnico).

## Classificação de Dados no Domínio

| Categoria | Exemplos no Certame | Regra Obrigatória |
| :--- | :--- | :--- |
| **Público Controlado (Edital)** | Número de inscrição, nome civil/social, notas, classificação, CPF mascarado (`***.123.456-**`) | Exibível em listas oficiais; vedado expor CPF completo junto a outros dados cadastrais. |
| **Pessoal Restrito (PII)** | CPF completo, RG, filiação, data de nascimento, endereço, e-mail, telefone, conta/PIX de devolução | Acesso autenticado restrito ao titular e papéis autorizados; nunca em logs ou URLs. |
| **Sensível Crítico (Art. 11 LGPD)** | Laudo médico PCD, CID, vídeo/foto/parecer de heteroidentificação, comprovante CadÚnico/doador de medula | Criptografia de campo no banco + bucket privado `s2-docs-private` + URL pré-assinada `<= 120s` + auditoria de leitura. |

## Procedimento de Revisão e Implementação

### 1. Storage e Upload Seguro (`s2-docs-private`)
1. Confirmar que o storage usa `AWS_STORAGE_BUCKET_NAME = "s2-docs-private"`, `default_acl = None`, `querystring_auth = True` e `file_overwrite = False`.
2. Nomear a chave S3 apenas com UUID opaco: `candidatos/{certame_uuid}/{categoria}/{uuid4}.{ext}` — **jamais incluir CPF ou nome no key path**.
3. Validar *magic bytes* reais do arquivo (`%PDF-`, PNG/JPEG headers) e rejeitar poliglotas/executáveis.
4. Registrar `DOCUMENT_ACCESSED` em `AuditLogEntry` toda vez que um membro de banca/perícia solicitar geração de URL pré-assinada de laudo ou mídia sensível.

### 2. Sanitização de Logs, Exceções e Filas
- Auditar chamadas `logger.info/warning/error/exception`, payloads Celery e respostas de erro `4xx/5xx`:
  - Substituir CPF por máscara `***.XXX.XXX-**` ou referência interna `candidato_uuid`.
  - Nunca passar dicionários brutos `request.POST` / `request.data` para logs.
  - Garantir `SENSITIVE_VARIABLES` e `SafeExceptionReporterFilter` ativos no Django.

### 3. Retenção Legal vs. Anonimização (Sem Hard Delete)
- Durante o prazo de validade do concurso + prazo prescricional de ações e auditoria externa (TCE/TCU), pedidos de exclusão sob LGPD são respondidos com base no **cumprimento de obrigação legal/regulatória e execução de políticas públicas** (Art. 7º, II e III; Art. 16, I, LGPD), mantendo o registro bloqueado para fins alheios ao certame.
- Expirado o prazo legal de retenção:
  1. Executar comando transacional de **anonimização irreversível**: substituir nome, e-mail, telefone, endereço e documento criptografado por tokens irreversíveis, remover objetos expirados em `s2-docs-private` conforme política homologada e preencher `anonymized_at`;
  2. Preservar `id`, contagens estatísticas de inscritos/cotas e integridade referencial da trilha `AuditLogEntry` (que nunca deve conter PII sensível cru em `diff_payload`).

## Checklist de Auditoria Rápida
- [ ] Algum bucket ou endpoint serve documento de candidato sem assinatura temporária e checagem de vínculo RBAC?
- [ ] Existe CPF completo, CID, endereço ou presigned URL sendo gravado em logs ou argumentos Celery?
- [ ] Páginas autenticadas no Next.js enviam `Cache-Control: private, no-store, max-age=0`?
- [ ] Existe algum `.delete()` físico em modelo de candidato/inscrição/laudo? (Deve falhar com `HardDeleteForbiddenError`.)
