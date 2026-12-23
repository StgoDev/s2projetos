---
trigger: always_on
---

# Regra 01 — Storage Privado, LGPD e Proibição de Hard Delete

## 1. Documentos e Laudos Estritamente Privados
- **Proibição absoluta de bucket público:** Nunca crie, configure ou utilize buckets S3/MinIO com política `public`, `download` ou `AWS_DEFAULT_ACL = "public-read"` para artefatos de candidatos (documentos civis, comprovantes de isenção/CadÚnico, títulos, laudos médicos PCD, mídias de heteroidentificação, folhas de resposta ou anexos de recursos).
- **Bucket único privado de candidatos:** Utilize `s2-docs-private` com `querystring_auth=True`, `file_overwrite=False` e TTL máximo de `120` segundos para URLs pré-assinadas de leitura.
- **Validação de upload:** Todo upload deve validar tamanho máximo, assinatura binária (*magic bytes*, não apenas extensão/`Content-Type`), gerar chave S3 opaca baseada em UUIDv4 (sem CPF ou nome do candidato no path/filename) e calcular hash `SHA-256` do arquivo recebido antes de confirmar o vínculo.
- **Acesso auditado a dados sensíveis (Art. 11 LGPD):** Visualização ou download de laudo médico PCD ou parecer de heteroidentificação exige permissão específica do papel (`pericia_medica_pcd`, `banca_heteroidentificacao`, `auditoria_controle_interno` ou o próprio titular) e gera evento de leitura auditada.
- *(Nota: Editais públicos e anexos normativos oficiais publicados pela banca podem ser servidos via rota pública cacheável com hash SHA-256 público, mas em prefixo/bucket estritamente separado de `s2-docs-private`.)*

## 2. Minimização, Mascaramento e Logs (LGPD)
- **Logs limpos de PII:** É proibido registrar CPF completo, RG, data de nascimento combinada com nome, CID médico, endereço, telefone, token JWT ou URL pré-assinada completa em `logger.*`, `print`, Sentry ou payloads de erro HTTP.
- **Transparência vs. Privacidade em Listas Públicas:** Em listagens públicas de resultados/convocação, exiba identificador de inscrição, nome conforme edital e CPF mascarado (`***.123.456-**`), nunca expondo CID clínico, endereço residencial ou telefone.
- **Criptografia de campos sensíveis:** Dados médicos/biográficos de alta sensibilidade armazenados no banco devem usar criptografia autenticada em nível de aplicação (`Fernet`/AES-GCM com chave externa) além de TLS/criptografia em disco.

## 3. Proibição de Hard Delete em Registros Auditáveis
- **Nunca usar `DELETE` físico:** Modelos de edital, cargo, inscrição, pagamento/isenção, gabarito, nota, recurso, parecer de banca, snapshot de classificação e convocação **devem** herdar `SoftArchiveAuditModel` (ou bloquear `DELETE` via constraint/trigger PostgreSQL).
- **Ciclo de vida legal:** Cancelamentos, retificações ou exclusões a pedido do titular durante prazo legal de guarda de concurso público (controle externo TCE/TCU/MP e prescrição administrativa/judicial) não apagam registros: aplicam transição explícita de status (`CANCELADA`, `RETIFICADA`, `ARQUIVADA`) e, quando expirada a retenção legal, executam **anonimização irreversível controlada** preservando integridade estatística e contábil do certame.
