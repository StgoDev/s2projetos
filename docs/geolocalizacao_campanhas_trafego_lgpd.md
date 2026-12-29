# Geolocalização Anônima para Direcionamento de Campanhas — Arquitetura Next.js 15, Tráfego First-Party e Governança LGPD

Este documento especifica a arquitetura oficial da plataforma **s2projetos.com.br** para obtenção, agregação e uso estratégico de **geolocalização macro-regional (`UF`, `Município-Polo` e `Afinidade Territorial de Certame`)** voltada ao direcionamento de campanhas de concursos públicos e processos seletivos, em conformidade estrita com a **Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD)** e com a **Regra 01** do projeto.

---

## 1. Visão Geral e Princípios Inegociáveis

Diferentemente de e-commerces ou aplicativos de entrega que solicitam coordenadas GPS de rua (`navigator.geolocation`), um portal institucional de concursos públicos precisa de **inteligência territorial regionalizada** (estados, mesorregiões e municípios-polo vizinhos aos órgãos contratantes) **sem gerar atrito de usabilidade e sem armazenar dados pessoais identificáveis**.

### Os 4 Invariantes de Privacidade e Performance:
1. **Zero Pop-up de GPS no Navegador:** a plataforma nunca invoca `navigator.geolocation.getCurrentPosition()`, evitando rejeição visual e coleta desnecessária de coordenadas físicas exatas.
2. **Zero Armazenamento de IP Bruto (*RAM-Only Resolution*):** o endereço IP da requisição é considerado dado pessoal pela LGPD. Ele é lido **exclusivamente em memória volátil (`RAM`)** durante fração de milissegundo para tradução em `(UF, Município-Polo, Macro-Região IBGE)` e **descartado imediatamente**, jamais sendo gravado em tabelas PostgreSQL, cookies, logs de aplicação ou arquivos.
3. **Filtro Automático de *k-Anonimato* (`k >= 5`):** na exibição de relatórios administrativos em `/gestao/marketing`, municípios com menos de `5` interações acumuladas no período analisado são automaticamente consolidados sob o rótulo `"Demais localidades — {UF}"`, impedindo qualquer reidentificação indireta em municípios pequenos.
4. **Condicionamento Estrito ao Consentimento LGPD (`s2_lgpd_consent`) e Isolamento de Rotas:**
   - Se o visitante optar por **`Apenas Essenciais`** na Central de Preferências de Privacidade e Cookies (LGPD), nenhuma resolução geográfica de campanha nem gravação do cookie regional `s2_geo_ctx` é realizada.
   - As rotas autenticadas (`/candidato/*`, `/gestao/*`, `/banca/*`, `/orgao/*`) permanecem 100% isoladas de rastreamento publicitário.

---

## 2. Particularidade Técnica do Next.js 15 em Ambiente Docker / VPS (Hostinger)

A plataforma utiliza **Next.js 15 (`15.1.6`, App Router)** empacotado em container Docker próprio (`docker-compose.prod.yml`).

### 2.1. Remoção de `request.geo` no Next.js 15
No Next.js 15, os objetos `request.geo` e `request.ip` (que dependiam exclusivamente da rede proprietária da Vercel no Next.js 13/14) foram **oficialmente removidos**. Em ambientes *self-hosted* (VPS Hostinger, AWS, GCP, On-Premise), o Next.js não embarca banco GeoIP nativo.

### 2.2. Cadeia de Resolução em 3 Camadas (Zero Latência de API Externa)

Para garantir resposta em `< 0,5 ms`, imunidade a *rate-limits* em dias de abertura de edital e funcionamento autônomo com ou sem CDN externa, o sistema adota o padrão **Chain of Responsibility (OOP / SOLID)**:

```text
[Visitante]
   │
   ▼
[Proxy Reverso VPS / Cloudflare]
   ├── Injeta CF-IPCountry, CF-Region-Code, CF-IPCity (quando sob Cloudflare)
   └── Injeta X-Forwarded-For / X-Real-IP (Nginx / Traefik na VPS)
   │
   ▼
[Next.js 15 BFF (/api/marketing/evento & /api/marketing/performance)]
   ├── Verifica cookie First-Party `s2_lgpd_consent` (performance_stats / marketing_public)
   ├── Se NÃO consentido -> Ignora cabeçalhos de rede e não grava `s2_geo_ctx`
   └── Se consentido -> Encaminha cabeçalhos efêmeros internos ao Backend Python
   │
   ▼
[Backend Django — GeoLocationResolver (em RAM)]
   ├── Camada 1 (0 ms): Lê cabeçalhos de borda (CF-Region-Code / CF-IPCity / X-Geo-UF)
   ├── Camada 2 (< 0,2 ms): Resolve IP em memória via base offline `.mmdb` (DB-IP / GeoLite2)
   │                        e DESCARTA o IP bruto imediatamente
   └── Camada 3 (0 ms): Cruza com Afinidade Territorial do Certame/Órgão (`OrgaoContratante.uf`)
   │
   ▼
[Persistência PostgreSQL 100% Agregada]
   └── Incrementa apenas contadores diários por (data_brt, uf, cidade_polo, utm_source, utm_campaign)
```

---

## 3. Mitigação do Efeito CGNAT em Redes Móveis 4G/5G no Brasil

Em concursos públicos municipais e estaduais, mais de **70% do tráfego ocorre via smartphones em redes móveis 4G/5G**. No Brasil, operadoras móveis utilizam **CGNAT regionalizado**:
- Um candidato localizado fisicamente em **Buriti dos Lopes-PI** ou **Luís Correia-PI** navegando pelo 4G frequentemente sai para a internet através de um *gateway* da operadora registrado em **Teresina-PI** ou **Fortaleza-CE**.

Para evitar distorções no planejamento de mídia paga, a plataforma trabalha com **Dupla Dimensão Geográfica**:

| Dimensão | Fonte do Sinal | Para que serve no Marketing |
| :--- | :--- | :--- |
| **1. Origem de Conexão (GeoIP Passivo)** | Cabeçalho CDN (`CF-Region-Code`/`CF-IPCity`) ou resolução local `.mmdb` em RAM | Mostra de quais estados (`UF`) e capitais/polos de telecomunicação o tráfego bruto está partindo (útil para alcance macro e diagnóstico de latência regional `Web Vitals`). |
| **2. Afinidade Territorial de Certame (First-Party)** | `OrgaoContratante.uf` + Município do Edital/Notícia consultado + campanha `UTM` | Mostra com **100% de exatidão** qual polo municipal/estadual despertou interesse real de leitura e início de inscrição, independentemente do roteamento 4G da operadora. |

---

## 4. Configuração de Infraestrutura em Produção (Hostinger VPS & Cloudflare)

### 4.1. Cenário A — Domínio `s2projetos.com.br` com Proxy Cloudflare Ativo (Recomendado)
Quando a nuvem laranja (*Proxied*) da Cloudflare está ativa sobre o DNS de `s2projetos.com.br` e `www.s2projetos.com.br`:
1. No painel da Cloudflare, em **Rules → Transform Rules → Managed Transforms**, ative **"Add visitor location headers"**.
2. A Cloudflare entregará automaticamente em todas as requisições HTTPS:
   - `cf-ipcountry` (ex.: `BR`)
   - `cf-region-code` (ex.: `PI`, `MA`, `CE`)
   - `cf-ipcity` (ex.: `Parnaíba`, `Teresina`)
3. A plataforma detecta esses cabeçalhos automaticamente na **Camada 1**, sem precisar de nenhum arquivo adicional.

### 4.2. Cenário B — Acesso Direto na VPS sem Cloudflare (Base Offline `.mmdb`)
Para resolução autônoma sem Cloudflare:
1. Garanta que o proxy reverso da VPS (Nginx/Traefik) repasse `X-Forwarded-For` e `X-Real-IP` para o serviço `frontend:3000`:
   ```nginx
   proxy_set_header X-Real-IP $remote_addr;
   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
   ```
2. Opcionalmente, monte um arquivo gratuito **DB-IP City Lite** (`dbip-city-lite.mmdb`) ou **MaxMind GeoLite2-City** no container `backend` e aponte a variável de ambiente no `.env`:
   ```dotenv
   GEOIP_MMDB_PATH=/app/geoip/dbip-city-lite.mmdb
   ```
   Quando `GEOIP_MMDB_PATH` estiver presente, a **Camada 2** (`maxminddb`) resolve `UF` e `Cidade` localmente em memória RAM em `< 0,2 ms`. Caso o arquivo não esteja montado, o sistema opera normalmente utilizando cabeçalhos de borda (se presentes) e a **Camada 3 (Afinidade Territorial por UF do Edital/UTM)**.

---

## 5. Cookie First-Party de Contexto Regional (`s2_geo_ctx`)

Quando o visitante consente com **Comunicação & Divulgação Pública (`marketing_public: true`)**, o portal pode manter o cookie first-party leve `s2_geo_ctx`:
- **Conteúdo máximo permitido:** `{"uf":"PI","macro_regiao":"NORDESTE"}` (validade 30 dias, `SameSite=Lax`, **zero IP, zero coordenada GPS, zero identificador pessoal**).
- **Finalidades no Next.js 15 SSR:**
  1. **Priorização Regional Opcional no `.hero-banner`:** quando habilitada pelo operador em `/gestao/marketing`, permite que visitantes de determinada `UF` vejam prioritariamente em destaque no palco principal as campanhas vinculadas a editais do seu próprio estado (mantendo todas as demais notícias acessíveis no seletor).
  2. **Limpeza Imediata na Revogação:** caso o usuário altere sua preferência para `Apenas Essenciais` na Central LGPD, o cookie `s2_geo_ctx` é expirado (`Max-Age=0`) instantaneamente no navegador.

---

## 6. Guia Prático de Uso para Direcionamento de Campanhas em `/gestao/marketing`

Na sub-aba **Geolocalização & Polos de Campanha** dentro de `/gestao/marketing`:
1. **Raio de Mídia Paga (Meta Ads / Instagram / Google Ads):** verifique quais cidades-polo lideram os acessos e concentre os conjuntos de anúncios (*Ad Sets*) no município do órgão contratante + nas 3 a 5 cidades-polo vizinhas com maior volume de leitura de edital.
2. **Alocação por Canal Regional (`UF × utm_source`):** identifique se determinado estado responde melhor a grupos/links de **WhatsApp**, **Instagram Stories** ou **Busca Google**, ajustando os links gerados no modal `Links Rastreados (UTM)`.
3. **Prospecção Institucional B2G:** acompanhe estados e municípios que apresentam visitas orgânicas recorrentes na página institucional mesmo sem edital aberto, sinalizando oportunidade comercial junto a Prefeituras, Câmaras e Autarquias locais.
