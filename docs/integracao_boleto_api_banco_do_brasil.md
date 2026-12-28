# Documentação Técnica e Operacional — Integração de Boleto Registrado com a API do Banco do Brasil (`apps/financeiro`)

Este documento especifica a arquitetura, os requisitos bancários/criptográficos, o mapeamento de dados, os fluxos de emissão e conciliação idempotente e o roteiro de homologação para integrar o módulo financeiro da plataforma **s2projetos.com.br** ([`backend/apps/financeiro/`](../backend/apps/financeiro/)) à **API Oficial de Cobranças v2 do Banco do Brasil (`Portal Developers BB`)**.

---

## 1. Visão Geral da Arquitetura de Integração

O módulo `financeiro` da **s2projetos.com.br** já foi construído com separação transacional (`Cobranca`, `TransacaoGateway`, `IdempotencyLedger`, `select_for_update()` e trilha imutável `AuditLogEntry`). A integração com o Banco do Brasil conecta-se a essa fundação por meio de um **Adaptador Isolado (`SOLID — Dependency Inversion`)**, suportando tanto **Boleto Bancário Tradicional** (ex.: editais que vedam PIX) quanto **Boleto Híbrido BB (Código de Barras FEBRABAN + QR Code PIX integrado)** quando autorizado pelo edital.

```mermaid
sequenceDiagram
    actor Cand as Candidato (/candidato)
    participant Next as Frontend Next.js (BFF)
    participant Fin as Django (apps/financeiro)
    participant Redis as Redis (Cache Token OAuth2 & Fila Celery)
    participant BB as API Banco do Brasil (mTLS + OAuth2)
    participant S3 as MinIO S3 Privado (s2-docs-private)

    Cand->>Next: Confirma Inscrição (Método: BOLETO)
    Next->>Fin: POST /api/v1/inscricoes/me/inscrever
    Fin->>Redis: Lê access_token BB em cache (ou renova em oauth.bb.com.br)
    Fin->>BB: POST /cobrancas/v2/boletos?gw-dev-app-key=... (mTLS)
    BB-->>Fin: 201 Created (numeroTituloCliente, linhaDigitavel, codigoBarraNumerico, qrCode)
    Fin->>Fin: Grava Cobranca (PENDENTE) + AuditLogEntry (HMAC-SHA256)
    Fin->>S3: Gera PDF oficial do Boleto FEBRABAN em s2-docs-private
    Fin-->>Cand: Exibe Linha Digitável copiável + Download Privado do Boleto PDF

    Note over Fin,BB: Baixa e Conciliação Dupla (Idempotente)
    BB->>Fin: Canal 1: Webhook BB de Liquidação (mTLS) -> IdempotencyLedger
    Redis->>Fin: Canal 2 (Contingência Celery): Varredura periódica GET /cobrancas/v2/boletos
    Fin->>Fin: select_for_update() -> Cobranca=PAGA + Inscricao=CONFIRMADA + AuditLogEntry
```

---

## 2. Pré-Requisitos Bancários e Credenciais (Banco do Brasil)

Antes de ativar o conector em produção, a **S2 Projetos** (ou o Órgão Público titular da conta arrecadadora, quando a taxa ingressar diretamente em conta municipal/estadual) deve reunir **5 itens junto à agência do Banco do Brasil e ao Portal Developers BB (`https://developers.bb.com.br`)**:

### 2.1. Parâmetros da Conta e Convênio de Cobrança BB
| Parâmetro Bancário | Exemplo | Descrição Operacional |
| :--- | :--- | :--- |
| **Agência (sem DV)** | `1234` | Agência detentora do convênio de cobrança. |
| **Conta Corrente (sem DV)** | `56789` | Conta corrente vinculada à carteira de cobrança. |
| **Número do Convênio (`numeroConvenio`)** | `3128557` | Código numérico de **7 dígitos** do convênio de cobrança eletrônica BB. |
| **Carteira (`numeroCarteira`)** | `17` | Carteira padrão de Cobrança Simples/Registrada do Banco do Brasil. |
| **Variação da Carteira (`numeroVariacaoCarteira`)** | `19` ou `35` | Variação habilitada na conta (ex.: `019`, `027`, `035`). |
| **Indicador PIX Híbrido (`indicadorPix`)** | `S` ou `N` | Controlado dinamicamente por certame conforme `certame.metodos_pagamento_aceitos` (`"S"` apenas se `"PIX"` também for permitido pelo edital; `"N"` quando o edital aceitar exclusivamente `"BOLETO"`). |

### 2.2. Credenciais Técnicas e Certificado Digital ICP-Brasil (mTLS)
1. **Aplicação no Portal Developers BB:**
   - Criar aplicação vinculada ao CNPJ titular do convênio e habilitar o escopo **`cobrancas.boletos-requisicao`** (registro/alteração/baixa) e **`cobrancas.boletos-info`** (consulta/conciliação).
   - Coletar:
     - `BB_CLIENT_ID`
     - `BB_CLIENT_SECRET`
     - `BB_DEVELOPER_APP_KEY` (`gw-dev-app-key`)
2. **Certificado Digital e-CNPJ A1 (ICP-Brasil) para mTLS Obrigatório em Produção:**
   - Em **Produção**, a API de Cobranças do Banco do Brasil exige **Mutual TLS (mTLS)**: toda chamada HTTPS ao endpoint `api.bb.com.br` precisa apresentar o certificado público (`cert.pem`) e a chave privada (`key.pem`) extraídos do **e-CNPJ A1** do titular do convênio.
   - Comandos para converter o arquivo `.pfx` do contador/certificadora em arquivos PEM protegidos no servidor (fora do Git!):
     ```bash
     # Extrair certificado público (client cert)
     openssl pkcs12 -in certificado_ecnpj_a1.pfx -clcerts -nokeys -out bb_client_cert.pem

     # Extrair chave privada sem passphrase para uso pelo worker/backend em diretório restrito (chmod 600)
     openssl pkcs12 -in certificado_ecnpj_a1.pfx -nocerts -nodes -out bb_client_key.pem
     chmod 600 bb_client_cert.pem bb_client_key.pem
     ```

---

## 3. Ambientes e Endpoints Oficiais do Banco do Brasil

| Finalidade | Ambiente de Homologação (Sandbox BB) | Ambiente de Produção BB (Exige mTLS ICP-Brasil) |
| :--- | :--- | :--- |
| **Token OAuth 2.0** | `https://oauth.sandbox.bb.com.br/oauth/token` | `https://oauth.bb.com.br/oauth/token` |
| **Base Cobranças v2** | `https://api.sandbox.bb.com.br/cobrancas/v2` | `https://api.bb.com.br/cobrancas/v2` |
| **Registrar Boleto** | `POST /boletos?gw-dev-app-key={APP_KEY}` | `POST /boletos?gw-dev-app-key={APP_KEY}` |
| **Consultar Boleto Individual** | `GET /boletos/{id}?numeroConvenio={CONV}&gw-dev-app-key={APP_KEY}` | `GET /boletos/{id}?numeroConvenio={CONV}&gw-dev-app-key={APP_KEY}` |
| **Listar Boletos Liquidados (Lote)** | `GET /boletos?indicadorSituacao=B&agenciaBeneficiario=...&contaBeneficiario=...` | `GET /boletos?indicadorSituacao=B&agenciaBeneficiario=...&contaBeneficiario=...` |

### 3.1. Ciclo do Token OAuth 2.0 com Cache em Redis
- Fluxo: `grant_type=client_credentials` com `Basic Auth (base64(client_id:client_secret))` e `scope=cobrancas.boletos-info cobrancas.boletos-requisicao`.
- O token retornado pelo BB possui validade típica de `600s` (`10 minutos`).
- **Boa prática na `s2projetos.com.br`:** armazenar o `access_token` no `Redis` (banco `0` de cache já configurado no `docker-compose`) sob a chave `bb:oauth2:cobrancas:{convenio}` com `TTL = expires_in - 60s`, evitando pedir um novo token a cada inscrição em picos de último dia de edital.

---

## 4. Regras de Formatação e Mapeamento de Domínio (`s2projetos` ↔ `Banco do Brasil`)

### 4.1. Regra Oficial do `Nosso Número` no Banco do Brasil (`20 caracteres`)
Para convênios de **7 posições** (padrão atual do BB, Carteira 17), o campo `numeroTituloCliente` exige **exatamente 20 dígitos numéricos**, formados por:

```text
000  +  [7 dígitos do Convênio]  +  [10 dígitos sequenciais únicos da inscrição/cobrança]
```

- **Exemplo prático:**
  - Convênio BB: `3128557`
  - Sequencial único gerado por `Sequence` PostgreSQL (`financeiro_bb_nosso_numero_seq`): `0000014829`
  - `nosso_numero` gravado em `Cobranca.nosso_numero`: **`00031285570000014829`** (20 dígitos, único no banco e rastreável de ponta a ponta).

### 4.2. Conformidade LGPD no Envio dos Dados do Pagador (`pagador`)
O Banco Central do Brasil (regras da Nova Plataforma de Cobrança FEBRABAN / CIP) **obriga** que todo boleto registrado contenha o **CPF (`tipoInscricao: 1`, `numeroInscricao`) e o Nome do Pagador**.
- Como a plataforma **s2projetos.com.br** armazena o CPF do candidato criptografado com `Fernet` (`CandidatoProfile.cpf_encrypted` — Regra 01):
  1. O adaptador `BancoDoBrasilCobrancaAdapter` descriptografa `cpf_encrypted` **exclusivamente em memória RAM** no instante da chamada `POST /cobrancas/v2/boletos`;
  2. **Jamais** grava o CPF aberto em logs (`logger.*`), exceções HTTP ou `AuditLogEntry.diff_payload` (o `sanitize_diff_payload` de [`backend/apps/core_audit/lgpd.py`](../backend/apps/core_audit/lgpd.py) já mascara/redige automaticamente qualquer chave `cpf`);
  3. Para o endereço do pagador: caso o edital não colete endereço residencial na inscrição (minimização de dados LGPD), ou coleta CEP/Cidade/UF simplificados no perfil ou utiliza o endereço administrativo previsto nas regras de homologação do convênio.

### 4.3. Payload Oficial de Registro (`POST /cobrancas/v2/boletos`)
```json
{
  "numeroConvenio": 3128557,
  "numeroCarteira": 17,
  "numeroVariacaoCarteira": 35,
  "codigoModalidade": 1,
  "dataEmissao": "24.12.2026",
  "dataVencimento": "08.01.2027",
  "valorOriginal": 100.00,
  "codigoAceite": "N",
  "codigoTipoTitulo": 2,
  "descricaoTipoTitulo": "DM",
  "indicadorPermissaoRecebimentoParcial": "N",
  "numeroTituloBeneficiario": "INSC-PMBL-002-2026",
  "campoUtilizacaoBeneficiario": "TAXA INSCRICAO CERTAME",
  "numeroTituloCliente": "00031285570000014829",
  "mensagemBloquetoOcorrencia": "REFERENTE A INSCRICAO PROTOCOLO INSC-PMBL-002-2026-A1B2C3D4. NAO RECEBER APOS O VENCIMENTO.",
  "pagador": {
    "tipoInscricao": 1,
    "numeroInscricao": 12345678909,
    "nome": "NOME DO CANDIDATO EM CAIXA ALTA",
    "endereco": "CONFORME CADASTRO DO CANDIDATO",
    "cep": 64230000,
    "cidade": "BURITI DOS LOPES",
    "bairro": "CENTRO",
    "uf": "PI"
  },
  "indicadorPix": "N"
}
```
> **Observação importante sobre formato de datas no BB:** a API v2 do Banco do Brasil exige datas separadas por **ponto** no formato **`DD.MM.AAAA`** (ex.: `"08.01.2027"`), e valores decimais com ponto (`100.00`), sempre validados a partir de `Decimal` no Python (nunca `float` arbitrário).

---

## 5. Evolução Recomendada no Modelo `Cobranca` (`backend/apps/financeiro/models.py`)

O modelo atual [`Cobranca`](../backend/apps/financeiro/models.py) já contém `nosso_numero`, `txid_pix`, `metodo`, `valor_nominal`, `valor_pago`, `vencimento_em`, `pago_em`, `status`, `observacao_conciliacao` e `conciliado_por_id`. Para armazenar os artefatos retornados pelo Banco do Brasil sem precisar reconsultar a API a cada abertura de tela do candidato, recomenda-se adicionar via migration aditiva (sem quebrar dados existentes):

| Novo Campo em `Cobranca` | Tipo Django | Papel |
| :--- | :--- | :--- |
| `convenio_bancario` | `CharField(max_length=20, blank=True, default="")` | Número do convênio BB utilizado na emissão (suporta múltiplos convênios caso um edital arrecade na conta da S2 Projetos e outro na conta de uma Prefeitura). |
| `linha_digitavel` | `CharField(max_length=64, blank=True, default="")` |Os 47 dígitos da linha digitável FEBRABAN para botão **"Copiar Código do Boleto"** no celular/computador. |
| `codigo_barras` | `CharField(max_length=48, blank=True, default="")` | Os 44 dígitos do código de barras padrão `Interleaved 2 of 5` (ITF-14/FEBRABAN) para renderizar o PDF do boleto. |
| `pix_copia_e_cola` | `TextField(blank=True, default="")` | EMV `qrCode.emv` retornado pelo BB quando `indicadorPix="S"`. |
| `boleto_pdf_storage_key` | `CharField(max_length=255, blank=True, default="")` | Chave privada UUID no bucket `s2-docs-private` com o PDF FEBRABAN gerado. |
| `gateway_provedor` | `CharField(max_length=32, default="BANCO_DO_BRASIL")` | Identifica o motor emissor (`SIMULADO_LOCAL` vs `BANCO_DO_BRASIL`). |

### 5.1. Desenho Orientado a Objetos (SOLID) Sugerido em `apps/financeiro/gateways/`
```text
backend/apps/financeiro/
├── gateways/
│   ├── base.py              # Interface abstrata `BoletoGatewayPort` (registrar, consultar, baixar)
│   ├── banco_do_brasil.py   # `BancoDoBrasilCobrancaAdapter` (OAuth2 Redis + mTLS + retry seguro)
│   └── local_mock.py        # `LocalSimulatedBoletoAdapter` (usado em dev/testes offline sem rede)
├── pdf_boleto.py            # Renderizador local do layout FEBRABAN em PDF (código de barras ITF)
└── tasks.py                 # Tasks Celery idempotentes de emissão e conciliação periódica BB
```

> **Por que gerar o PDF do Boleto dentro do próprio backend Python (`pdf_boleto.py`)?**
> A API REST v2 do Banco do Brasil **não retorna um arquivo `.pdf` pronto** — ela retorna os dados oficiais registrados na CIP (`linhaDigitavel`, `codigoBarraNumerico`, `numeroTituloCliente`, `beneficiario` e `qrCode.emv`). Gerar o PDF padrão FEBRABAN no Python e salvá-lo em `s2-docs-private` garante download instantâneo para o candidato, layout institucional limpo com os dados do Edital/Cargo/Protocolo e hash `SHA-256` auditável.

---

## 6. Estratégia de Conciliação e Baixa Automática (3 Canais Integrados e Idempotentes)

Em concursos públicos, **nenhum pagamento legítimo pode ficar sem baixa**. Por isso, a arquitetura opera com **3 canais convergentes**, todos protegidos por `select_for_update()` e `IdempotencyLedger`:

### Canal 1 — Webhook Automático do Banco do Brasil (Tempo Real)
- Configurado no Portal Developers BB apontando para `POST https://s2projetos.com.br/api/v1/financeiro/webhooks/banco-do-brasil`.
- Segurança na borda (Nginx/Proxy + Django):
  1. Validação do certificado mTLS / token de autenticação do webhook BB;
  2. Extração da chave única determinística `idem_key = f"bb:{numeroTituloCliente}:{dataLiquidacao}"`;
  3. Invocação da rotina já existente `processar_webhook_pagamento` ([`backend/apps/financeiro/models.py`](../backend/apps/financeiro/models.py)):
     - Se o BB reenviar o mesmo evento 3 vezes, o `IdempotencyLedger` captura o `IntegrityError` e devolve `HTTP 200 OK` sem duplicar `TransacaoGateway` nem `AuditLogEntry`;
     - Na primeira entrega válida, marca `Cobranca.status = PAGA`, `Inscricao.status = CONFIRMADA`, grava `PAYMENT_CONFIRMED` na trilha `HMAC-SHA256` e dispara a task Celery `emitir_cci_inscricao_task`.

### Canal 2 — Varredura Ativa de Conciliação via Celery (`Polling` de Contingência)
- Mesmo com webhook ativo, oscilações momentâneas de rede entre o banco e a VPS podem ocorrer, além da compensação interbancária noturna de boletos pagos em outros bancos (`D+1 útil`).
- Uma task Celery agendada (`conciliar_boletos_liquidados_bb_task`, a cada `15 minutos` em dias úteis e `5 minutos` nas 48h finais de inscrição):
  1. Consulta `GET /cobrancas/v2/boletos?indicadorSituacao=B&dataInicioMovimento=...` (títulos **B**aixados/Liquidados no dia);
  2. Para cada `numeroTituloCliente` localizado que ainda esteja `PENDENTE` no PostgreSQL, executa a **mesma função idempotente de baixa**, garantindo 100% de convergência contábil mesmo se um webhook tiver falhado.

### Canal 3 — Conferência Manual de Comprovante Enviado pelo Candidato *(Já Implementado!)*
- Cobre casos excepcionais (ex.: pagamento efetuado no último minuto antes do fechamento da lista preliminar de inscritos enquanto a compensação bancária `D+1` ainda está em trânsito).
- O candidato anexa o comprovante (`PDF`, `PNG` ou `JPG`) em `/candidato`, e o perfil `FINANCEIRO` confere em `/gestao/inscricoes`. Quando o arquivo de retorno/webhook do BB chega no dia seguinte, o `select_for_update()` verifica que `cobranca.status == PAGA`, registra apenas o vínculo externo em `TransacaoGateway` e não duplica receita.

---

## 7. Variáveis de Ambiente Necessárias (`.env` / `.env.prod`)

Ao ativar o módulo do Banco do Brasil, adicionar ao `.env` do servidor (nunca versionando segredos reais no Git):

```dotenv
# --- Gateway de Boleto Registrado — Banco do Brasil (API Cobranças v2) ---
# Valores aceitos: LOCAL_SIMULADO (padrão dev) | BANCO_DO_BRASIL
PAYMENT_GATEWAY_PROVIDER=BANCO_DO_BRASIL

# Ambiente BB: sandbox | production
BB_ENVIRONMENT=sandbox
BB_OAUTH_URL=https://oauth.sandbox.bb.com.br/oauth/token
BB_COBRANCAS_BASE_URL=https://api.sandbox.bb.com.br/cobrancas/v2

# Credenciais do Portal Developers BB (https://developers.bb.com.br)
BB_DEVELOPER_APP_KEY=CHANGE_ME_GW_DEV_APP_KEY
BB_CLIENT_ID=CHANGE_ME_BB_CLIENT_ID
BB_CLIENT_SECRET=CHANGE_ME_BB_CLIENT_SECRET

# Dados do Convênio de Cobrança BB (7 dígitos / Carteira 17)
BB_CONVENIO_NUMERO=3128557
BB_CARTEIRA_NUMERO=17
BB_VARIACAO_CARTEIRA=35
BB_AGENCIA_BENEFICIARIO=1234
BB_CONTA_BENEFICIARIO=56789
BB_BENEFICIARIO_NOME=S2 PROJETOS CONCURSOS E SELETIVOS LTDA
BB_BENEFICIARIO_CNPJ=00000000000100

# Certificado Digital ICP-Brasil e-CNPJ A1 para mTLS (obrigatório quando BB_ENVIRONMENT=production)
BB_MTLS_CERT_PATH=/run/secrets/bb_client_cert.pem
BB_MTLS_KEY_PATH=/run/secrets/bb_client_key.pem
```

---

## 8. Roteiro Passo a Passo de Homologação e Entrada em Produção

Para colocar a emissão real do Banco do Brasil no ar com segurança:

1. **Etapa 1 — Testes no Sandbox BB (`BB_ENVIRONMENT=sandbox`):**
   - Utilizar os dados fictícios oficiais do Sandbox do Portal Developers BB (Convênio `3128557`, Carteira `17`, Variação `35`, que não exigem mTLS nem movimentam dinheiro real);
   - Emitir 3 inscrições de teste e validar geração de `nosso_numero` de 20 dígitos, linha digitável, PDF FEBRABAN e baixa automática.
2. **Etapa 2 — Homologação Formal do Layout do Boleto com o BB (quando exigido pela agência):**
   - Algumas agências do BB solicitam o envio de **3 a 5 boletos em PDF gerados pelo sistema** com valores variados para leitura óptica do código de barras e validação da linha digitável antes de liberar o convênio de produção na API;
   - Após o *"De Acordo"* do suporte técnico de cobrança BB, habilitar as credenciais de **Produção** no Portal Developers BB e vincular o certificado **e-CNPJ A1** da empresa/órgão.
3. **Etapa 3 — Teste Piloto Real (`R$ 5,00` em Produção):**
   - Emitir 1 boleto real de valor simbólico em produção (`BB_ENVIRONMENT=production` com mTLS ativo), efetuar o pagamento real em aplicativo bancário, validar o recebimento do Webhook/Polling e conferir a mudança automática da inscrição para **`CONFIRMADA`** e a integridade da cadeia em `/gestao/convocacao` (*Verificar Integridade Criptográfica da Cadeia*).
