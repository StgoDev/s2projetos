# Estudo Analítico Revisado — Mapeamento Integral de Rotas, Redirecionamentos, Ações e Interceptação Global de Processamento (Next.js 15 + API Python)

## 1. Visão Geral da Arquitetura de Feedback Visual (`#7f1d1d` + `.center-nav-spinner`)

Na plataforma **s2projetos.com.br** (**Next.js 15.1.6 App Router + React 19 Server Components + API Python/Django 5**), o padrão oficial de retorno visual definido na **Regra 06** exige que **nenhuma transição de página, redirecionamento, consulta ou ação de formulário deixe a tela muda ou sem a animação global de processamento** (`NavigationFeedbackBar`: barra superior `#7f1d1d` + spinner central `.center-nav-spinner`, acompanhados de `InlineSpinner` contextual no botão acionado).

---

## 2. Diagnóstico Forense: Por Que Algumas Transições e Ações Escapavam da Animação Global?

A auditoria linha a linha sobre `NavigationFeedbackBar.tsx`, `useAsyncAction.ts`, `PageLoadingState.tsx` e os **24 componentes cliente interativos** identificou **6 lacunas técnicas exatas** responsáveis por desligar prematuramente (ou não acionar) a animação de processamento:

```mermaid
sequenceDiagram
    actor U as Usuário
    participant B as NavigationFeedbackBar (#7f1d1d + Spinner)
    participant L as Next.js loading.tsx (PageLoadingState)
    participant S as Server Component (SSR -> API Python)

    Note over U,S: Lacuna 1 — Desligamento Precoce durante o Streaming do loading.tsx
    U->>B: Clica em <Link href="/gestao/marketing"> (t = 0ms)
    B->>B: setNavigating(true) -> Acende animação
    B->>L: Next.js monta loading.tsx e JÁ atualiza usePathname() (t = 20ms)
    L-->>B: useEffect([pathname]) dispara setNavigating(false) em 20ms!
    Note right of B: ⚠️ A animação #7f1d1d sumia aos 20ms enquanto o Python<br/>ainda processava a página real em background!
    S-->>U: Página final monta depois sem o spinner global ativo
```

### As 6 Causas Técnicas Identificadas
1. **Desligamento precoce de `NavigationFeedbackBar` quando `loading.tsx` entra em cena (`t ≈ 20ms`):**
   - No Next.js 15 App Router, assim que o esqueleto `loading.tsx` (`PageLoadingState`) começa a ser transmitido (*streaming*), o hook `usePathname()` **já muda para a nova rota** antes de o Server Component terminar as consultas no Django/PostgreSQL.
   - Como `PageLoadingState` era um componente puramente passivo (sem vínculo com `AsyncActivityBus`), o `useEffect([pathname, searchKey])` de `NavigationFeedbackBar` desligava `navigating = false` em `~20ms`, apagando o `.center-nav-spinner` e a barra `#7f1d1d` no meio do carregamento real.
2. **Condição de corrida (`Race Condition`) entre `setOpState(REFRESHING_VIEW)` e `isPendingTransition` no React 19 (`useAsyncAction.ts`):**
   - Em `useAsyncAction.ts`, ao concluir o `fetch()` e chamar `setOpState(REFRESHING_VIEW)` seguido de `startTransition(() => { router.push(...); router.refresh(); })`, um frame intermediário com `isPendingTransition === false` (ou a conclusão do despacho de `router.push` antes da montagem da rota destino) disparava `releaseBusToken()` cedo demais.
   - Isso interrompia a animação global durante **redirecionamentos pós-formulário** (`Login`, `Logout`, `Cadastro`, `Confirmação de Inscrição`).
3. **Redirecionamentos programáticos (`router.push` / `router.replace`) e histórico do navegador (`Voltar` / `Avançar` — `popstate`) fora do listener de `<a onClick>`:**
   - `NavigationFeedbackBar` escutava apenas eventos DOM de clique em tags `<a>`.
   - Chamadas programáticas diretas a `router.push(...)` (como ao salvar rascunho em `NovoEditalWizardClient` → `/gestao/editais?criado=...`, salvar edição em `EditarEditalClient` → `/gestao/editais?editado=...` ou redirecionar após login/inscrição) e cliques nos botões **Voltar/Avançar** do navegador (`popstate`) não ativavam `navigating = true` na barra global.
4. **Ausência de `loading.tsx` próprios nos 10 sub-módulos irmãos de `/gestao/**`:**
   - No App Router, `app/gestao/loading.tsx` envolve apenas a entrada inicial no layout `/gestao`. Ao navegar entre rotas irmãs pelo menu lateral (ex.: de `/gestao/editais` para `/gestao/inscricoes`, `/gestao/convocacao` ou `/gestao/recursos`) sem `loading.tsx` na pasta de destino, a view antiga permanecia bloqueada aguardando o SSR completo.
5. **Liberação precoce no `finally` em ações manuais fora do `useAsyncAction`:**
   - Em `NovoEditalWizardClient.tsx` (`cadastrarOrgaoInline`), `router.refresh()` era chamado logo antes de um `finally { endGlobalProcessing(procToken); }`, encerrando o spinner antes da revalidação RSC concluir.
6. **Upload de PDF desacoplado no serviço base (`PdfUploadClient`):**
   - Enquanto `MarketingImageUploadService` aciona `AsyncActivityBus.begin/end` diretamente dentro do serviço OOP, `PdfUploadClient` dependia de o componente chamador lembrar de abrir e fechar o token manualmente.

---

## 3. Mapeamento Integral do Sistema (100% das Rotas, Links, Redirecionamentos e Ações)

### 3.1. Mapa das 19 Rotas de Página SSR (`force-dynamic`)

| # | Rota | Árvore / Perfil | `loading.tsx` Atual | Diagnóstico de Interceptação |
| :--- | :--- | :--- | :--- | :--- |
| 01 | `/` | Vitrine Pública + `.hero-banner` | `app/loading.tsx` | Precisa manter spinner ativo durante streaming do `PageLoadingState` |
| 02 | `/editais` | Lista Pública de Editais | `app/editais/loading.tsx` | Precisa manter spinner ativo durante streaming |
| 03 | `/editais/[slug]` | Página Pública + `?preview=1` | `app/editais/[slug]/loading.tsx` | Precisa manter spinner ativo inclusive na troca `?preview=1` |
| 04 | `/noticias` | Portal Público de Notícias | `app/noticias/loading.tsx` | Precisa manter spinner ativo durante streaming |
| 05 | `/noticias/[slug]` | Leitura de Notícia + `?preview=1` | `app/noticias/[slug]/loading.tsx` | Precisa manter spinner ativo durante streaming |
| 06 | `/candidato` | Login/Cadastro ou Painel Logado | `app/candidato/loading.tsx` | Sofre *same-route refresh* no Login, Cadastro e Logout (`/candidato` → `/candidato`) |
| 07 | `/candidato/inscrever/[slug]` | Ficha Oficial de Inscrição | `app/candidato/inscrever/[slug]/loading.tsx` | Redireciona via `router.push` para `/candidato?novo_protocolo=...` |
| 08 | `/gestao` | Visão Executiva & Indicadores | `app/gestao/loading.tsx` | Destino do `router.push("/gestao")` após Login Administrativo |
| 09 | `/gestao/login` | Autenticação da Equipe Interna | **Ausente** *(herda pai)* | Destino de `StaffLogoutButton` e redirect SSR de sessão expirada |
| 10 | `/gestao/editais` | Lista de Editais & Homologação | **Ausente** *(herda pai)* | Destino de `router.push` após Criar/Editar Edital e links de retorno |
| 11 | `/gestao/editais/novo` | Wizard PDF-First de Novo Edital | **Ausente** *(herda pai)* | Transição irmã a partir do Sidebar / Lista de Editais |
| 12 | `/gestao/editais/[codigo]/editar` | Edição Auditada de Edital | **Ausente** *(herda pai)* | Transição irmã acionada pelo botão `Editar` na tabela |
| 13 | `/gestao/editais/[codigo]/historico` | Linha do Tempo Antes/Depois | **Ausente** *(herda pai)* | Transição irmã acionada pelo botão `Histórico` na tabela |
| 14 | `/gestao/inscricoes` | Inscrições, Isenções & Financeiro | **Ausente** *(herda pai)* | Consulta pesada paginada + contadores de triagem |
| 15 | `/gestao/correcao-cega` | Correção às Cegas (Banca) | **Ausente** *(herda pai)* | Transição irmã no Sidebar |
| 16 | `/gestao/comissoes` | Split-View Heteroidentificação/PcD | **Ausente** *(herda pai)* | Transição irmã no Sidebar |
| 17 | `/gestao/recursos` | Recursos, Gabarito & Snapshots | **Ausente** *(herda pai)* | Transição irmã no Sidebar |
| 18 | `/gestao/convocacao` | Convocação RH & Trilha HMAC | **Ausente** *(herda pai)* | Consulta da cadeia criptográfica paginada |
| 19 | `/gestao/marketing` | Hero, Notícias, LGPD & Performance | `app/gestao/marketing/loading.tsx` | Possui `loading.tsx`, precisa manter spinner durante streaming |

---

### 3.2. Mapa Completo de Links de Navegação e Redirecionamentos

| Origem | Tipo de Transição | Destino | Mecanismo Atual & Ponto de Melhoria |
| :--- | :--- | :--- | :--- |
| **Cabeçalho & Rodapé (`layout.tsx`)** | `<Link>` interno | `/`, `/editais`, `/noticias`, `/candidato`, `/gestao` | Interceptado no clique, mas apagava cedo ao montar `loading.tsx`. |
| **Palco do Hero (`HeroEditorialStage.tsx`)** | `<Link>` CTA / Mural | `/noticias/[slug]`, `/noticias`, `/editais/[slug]` | Interceptar integralmente até fim do SSR da notícia/edital. |
| **Cards Públicos (`/`, `/editais`, `/noticias`)** | `<Link>` | `/editais/[slug]`, `/noticias/[slug]`, `/candidato?inscrever=...` | Manter animação até montagem completa (inclusive query `?inscrever=`). |
| **Barras de Prévia SSR (`EditalSsrPreviewBar`, Home e Notícia `?preview=1`)** | `<Link>` de retorno | `/gestao/editais`, `/gestao/marketing` | Garantir transição contínua da vitrine pública de volta ao console `/gestao`. |
| **Atalhos em `SuspendedNotice`** | `<Link>` em Portal (`document.body`) | Ex.: `/candidato#minhas-inscricoes` ou nova rota | Garantir classificação exata de mudança de rota vs. âncora na mesma página. |
| **Menu Lateral (`GestaoSidebarNav.tsx`)** | `<Link>` entre módulos irmãos | Todas as 9 rotas do menu `/gestao/**` | Adicionar `loading.tsx` folha em cada módulo + manter `.center-nav-spinner` ativo. |
| **Login / Cadastro Candidato (`CandidatoAuthTabs.tsx`)** | `fetch` + `router.refresh()` ou `router.push()` | `/candidato` (mesma URL!) ou `/candidato/inscrever/[slug]` | Corrigir corrida de `useTransition` e segurar `RouteTransitionBus` até a URL destino carregar. |
| **Logout Candidato (`CandidatoLogoutButton.tsx`)** | `fetch` + `router.push("/candidato")` | `/candidato` (mesma URL com sessão limpa) | Usar `refreshOnSuccess` sincronizado com `useTransition` real sem soltar o spinner antes da troca de árvore RSC. |
| **Ficha de Inscrição (`FormularioInscricaoClient.tsx`)** | `fetch` (+ upload PDF) + `router.push` | `/candidato?novo_protocolo=...` | Transferir posse do loading para `RouteTransitionBus` até `?novo_protocolo=` montar em `/candidato`. |
| **Login Administrativo (`StaffLoginForm.tsx`)** | `fetch` + `router.push("/gestao")` | `/gestao` | Transferir posse do loading para `RouteTransitionBus` até o dashboard `/gestao` terminar o SSR. |
| **Logout Administrativo (`StaffLogoutButton.tsx`)** | `fetch` + `router.push("/gestao/login")` | `/gestao/login` | Manter animação ativa até o formulário de login montar completamente. |
| **Criar / Editar Edital (`NovoEditalWizardClient`, `EditarEditalClient`)** | `fetch` + `router.push` | `/gestao/editais?criado=...` / `?editado=...` | Acionar `RouteTransitionBus.startProgrammaticNavigation(...)` para cobrir 100% do redirect pós-salvamento. |
| **Histórico do Navegador (Botões Voltar / Avançar)** | Evento `popstate` | Rota anterior/seguinte | Novo listener `popstate` em `NavigationFeedbackBar` quando `pathname + search` muda. |

---

### 3.3. Mapa Completo de Formulários, Consultas, Uploads e Ações de Processamento

| Módulo / Componente | Ações de Processamento Mapeadas | Status & Ajuste Necessário |
| :--- | :--- | :--- |
| **`ConsultaProtocoloCard.tsx`** | Consulta assíncrona de protocolo (`GET /api/candidato/protocolo/[p]`) | Coberto por `useAsyncAction` (blindar guarda `transitionStartedRef`). |
| **`VerificacaoCandidatoCard.tsx`** | Upload/remoção de Foto 3x4 e Documento Oficial com Foto + `router.refresh()` | Coberto por `useAsyncAction` (blindar ciclo completo do `refreshOnSuccess`). |
| **`DocumentoUploadBox.tsx`** | Upload de Comprovante de Pagamento, Títulos, Laudo PcD, Isenção + `router.refresh()` | Coberto por `useAsyncAction` (blindar ciclo completo do `refreshOnSuccess`). |
| **`B2gInstitutionalSection.tsx`** | Envio assíncrono de Solicitação de Proposta por Órgão Público (`POST /api/marketing/proposta-b2g`) | Coberto por `useAsyncAction`. |
| **`NovoEditalWizardClient.tsx` & `EditarEditalClient.tsx`** | 1) Upload e extração de PDF (`PdfUploadClient`); 2) Cadastro inline de Órgão (`cadastrarOrgaoInline`); 3) Gravação atômica do Edital + Redirect | **Ajustar:** encapsular `AsyncActivityBus` dentro de `PdfUploadClient`, aguardar `startTransition` em `cadastrarOrgaoInline` e conectar `router.push` ao `RouteTransitionBus`. |
| **`GestaoEditaisClient.tsx` & `EditalSsrPreviewBar.tsx`** | Homologar, Abrir Inscrições, Antecipar Janela, Tornar Indisponível e Liberar Edital | Cobertos por `useAsyncAction` + `refreshOnSuccess` (beneficiados pela correção da corrida `useTransition`). |
| **`GestaoInscricoesClient.tsx`, `InscricoesPaginatedSection.tsx`, `IsencoesTriageSection.tsx`** | Filtros de busca, paginação assíncrona, troca de abas de fila, exclusão auditada, deferimento/indeferimento individual e em lote, lote CCI Celery | Cobertos por `useAsyncAction` (garantir transição contínua também no `refreshOnSuccess`). |
| **`CorrecaoCegaClient.tsx`** | Gerar envelopes cegos, lançar nota anônima, assinar abertura de envelopes | Coberto por `useAsyncAction` + `refreshOnSuccess`. |
| **`ComissoesSplitViewClient.tsx`** | Gerar URL temporária `120s` (`s2-docs-private`) e registrar parecer PcD/Cotas | Coberto por `useAsyncAction` + `refreshOnSuccess`. |
| **`GestaoRecursosSnapshotsClient.tsx`** | Publicar gabarito, julgar recurso, gerar `ClassificationSnapshot` determinístico | Coberto por `useAsyncAction` + `refreshOnSuccess`. |
| **`GestaoConvocacaoAuditoriaClient.tsx` & `AuditTrailSection.tsx`** | Abrir lote RH, registrar posse/desistência/fim de fila, exportar pacote RH, verificar cadeia HMAC, filtrar/paginar auditoria | Cobertos por `useAsyncAction`. |
| **`GestaoMarketingClient.tsx`, `MarketingPublicationEditor.tsx`, `MarketingAnalyticsPerformancePanel.tsx`** | Filtrar publicações, upload de imagem social (`MarketingImageUploadService`), criar/editar/liberar/ocultar/arquivar notícia, salvar dados/tags LGPD, trocar janela `7/30/90 dias`, atualizar lead B2G | Cobertos por `useAsyncAction` e `MarketingImageUploadService`. |

---

## 4. Arquitetura Consolidada de Interceptação Total (v2 — Zero Lacunas)

Para eliminar definitivamente qualquer ponto cego, a arquitetura passa a operar com **3 mecanismos sincronizados em `AsyncFeedbackTracker.ts`**:

1. **`RouteTransitionBus` (Barramento Explícito de Ciclo de Vida de Rota):**
   - Mantém o estado de navegação ativo (`targetHref` + timestamp de segurança) tanto para cliques em `<a>` quanto para **`router.push` / `router.replace` programáticos** e eventos **`popstate` (Voltar/Avançar)**, encerrando somente quando a URL renderizada (`pathname + search`) alcança o destino.
2. **`SuspenseActivityBeacon` embutido em `PageLoadingState.tsx`:**
   - Enquanto qualquer `loading.tsx` estiver visível aguardando os dados da API Python, o próprio `PageLoadingState` mantém um token ativo no `AsyncActivityBus`. Assim, a barra `#7f1d1d` e o `.center-nav-spinner` **nunca desligam no meio do streaming SSR**.
3. **Guarda Estrita de Transição React 19 em `useAsyncAction.ts` + Cobertura Completa de `loading.tsx` nas 19 Rotas:**
   - `useAsyncAction` rastreia explicitamente o início e o término de `useTransition` e entrega redirecionamentos entre páginas ao `RouteTransitionBus`, garantindo continuidade visual ininterrupta (`0ms` de vácuo entre o `fetch()` e a nova página pronta).
