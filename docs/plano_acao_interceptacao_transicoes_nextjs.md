# Plano de Ação — Interceptação Total de Transições de Rota, Redirecionamentos e Ações Assíncronas (`NavigationFeedbackBar` v2)

Este documento consolida o plano técnico de engenharia derivado do estudo [`estudo_transicoes_nextjs_feedback_tempo_real.md`](./estudo_transicoes_nextjs_feedback_tempo_real.md), estabelecendo a arquitetura e as etapas de implementação para garantir **100% de cobertura da animação global de processamento** (`#7f1d1d` + `.center-nav-spinner` + spinner contextual em botões) em todas as **19 rotas de página**, links de redirecionamento e **24 componentes cliente interativos** da plataforma **s2projetos.com.br**.

---

## 1. Diagnóstico das 6 Lacunas de Interceptação Identificadas

1. **Desligamento precoce (`~20 ms`) durante o streaming de `loading.tsx`:**
   - Ao clicar em um `<Link>`, o Next.js 15 App Router atualiza `usePathname()` assim que o esqueleto `loading.tsx` ([`PageLoadingState.tsx`](../frontend/src/components/PageLoadingState.tsx)) entra em tela — fazendo [`NavigationFeedbackBar.tsx`](../frontend/src/components/NavigationFeedbackBar.tsx) desligar a barra superior `#7f1d1d` e o `.center-nav-spinner` **antes** de o backend Python terminar de responder o Server Component real.
2. **Condição de corrida de 1 frame no React 19 em [`useAsyncAction.ts`](../frontend/src/hooks/useAsyncAction.ts):**
   - Após o término do `fetch()`, a mudança `opState.phase === "REFRESHING_VIEW"` podia avaliar `isPendingTransition === false` antes da montagem efetiva da rota destino em `router.push(...)` (Login, Logout, Cadastro e Confirmação de Inscrição), liberando o token global prematuramente.
3. **Navegações programáticas (`router.push` / `router.replace`) e histórico do navegador (`Voltar/Avançar` — `popstate`) sem interceptação:**
   - O listener global monitorava apenas cliques de mouse em `<a href>`, deixando redirecionamentos via código (como gravação de rascunho/edição em [`NovoEditalWizardClient.tsx`](../frontend/src/app/gestao/editais/novo/NovoEditalWizardClient.tsx) e [`EditarEditalClient.tsx`](../frontend/src/app/gestao/editais/%5Bcodigo%5D/editar/EditarEditalClient.tsx)) e eventos `popstate` fora do indicador global.
4. **Ausência de `loading.tsx` próprios nos 10 sub-módulos irmãos de `/gestao/*`:**
   - Navegar pelo menu lateral entre rotas irmãs (ex.: `/gestao/editais` ↔ `/gestao/inscricoes` ↔ `/gestao/convocacao`) não acionava boundary Suspense folha no Next.js 15, pois apenas `/gestao/loading.tsx` (raiz) e `/gestao/marketing/loading.tsx` existiam.
5. **Liberação precoce no `finally` de `cadastrarOrgaoInline`:**
   - Em [`NovoEditalWizardClient.tsx`](../frontend/src/app/gestao/editais/novo/NovoEditalWizardClient.tsx), `endGlobalProcessing` rodava imediatamente após disparar `router.refresh()`, sem aguardar o ciclo `useTransition`.
6. **Upload de PDF desacoplado no cliente OOP (`PdfUploadClient`):**
   - [`PdfUploadService.ts`](../frontend/src/domain/editais/PdfUploadService.ts) não adquiria token próprio no `AsyncActivityBus`, diferentemente de [`MarketingImageUploadService.ts`](../frontend/src/domain/marketing/MarketingImageUploadService.ts).

---

## 2. Arquitetura de Interceptação Unificada (OOP / SOLID — Regra 05 & Regra 06)

```mermaid
flowchart LR
  subgraph Gatilhos["100% dos Gatilhos Interceptados"]
    ClickA["Cliques em <Link> / <a>\n(Página, Sidebar, Modais e Portals)"]
    ProgNav["Redirecionamentos Programáticos\n(router.push / Login / Logout / Salvar Edital / Inscrição)"]
    PopState["Histórico do Navegador\n(Voltar / Avançar - popstate)"]
    FetchAct["Ações de Formulário, Filtros,\nPaginação e Uploads (fetch / XHR)"]
  end

  subgraph Nucleo["Barramento Unificado OOP (AsyncFeedbackTracker.ts)"]
    RTBus["RouteTransitionBus\n(Segura animação até pathname+search atingir destino)"]
    ActBus["AsyncActivityBus\n(Segura animação durante fetch, useTransition e Suspense)"]
    Beacon["SuspenseActivityBeacon em PageLoadingState\n(Impede queda do spinner enquanto loading.tsx aguarda Python)"]
  end

  subgraph UI["Feedback Visual Ininterrupto"]
    Bar["NavigationFeedbackBar\nBarra #7f1d1d + .center-nav-spinner até o frame final"]
  end

  ClickA --> RTBus
  ProgNav --> RTBus
  PopState --> RTBus
  FetchAct --> ActBus
  Beacon --> ActBus
  RTBus --> Bar
  ActBus --> Bar
```

---

## 3. Etapas de Implementação

### Fase 1 — Núcleo OOP: `RouteTransitionBus` e `SuspenseActivityBeacon`
1. **Evoluir [`frontend/src/domain/ui/AsyncFeedbackTracker.ts`](../frontend/src/domain/ui/AsyncFeedbackTracker.ts):**
   - Implementar a classe **`RouteTransitionBus`** (compatível com `useSyncExternalStore`) para gerenciar transições iniciadas por cliques em `<a>`, chamadas programáticas (`RouteTransitionBus.beginTo(href)`) e histórico (`popstate`), encerrando somente quando `RouteTransitionBus.completeAt(pathname, search)` confirmar a chegada na rota destino (com *safety timeout* de `12s`).
2. **Conectar [`frontend/src/components/PageLoadingState.tsx`](../frontend/src/components/PageLoadingState.tsx) ao `AsyncActivityBus` (`SuspenseActivityBeacon.tsx`):**
   - Embutir um componente cliente leve dentro de `PageLoadingState` que adquire um token no `AsyncActivityBus` ao montar e só o libera ao desmontar (quando o Server Component Python conclui o streaming), impedindo que a animação `#7f1d1d` apague durante a exibição do `loading.tsx`.
3. **Atualizar [`frontend/src/components/NavigationFeedbackBar.tsx`](../frontend/src/components/NavigationFeedbackBar.tsx):**
   - Unificar a leitura de `RouteTransitionBus` + `AsyncActivityBus` + `window.addEventListener("popstate")`, preservando imunidade a chamadas silenciosas de `window.history.replaceState` usadas pelo `TransientUrlParamsCleaner` (Regra 07).

### Fase 2 — Blindagem de `useAsyncAction`, Wizards de Edital, Sidebar e Logout
1. **Corrigir a corrida de transição em [`frontend/src/hooks/useAsyncAction.ts`](../frontend/src/hooks/useAsyncAction.ts):**
   - Adicionar `transitionEnteredRef` para assegurar que `REFRESHING_VIEW` só libere o `AsyncActivityBus` após `useTransition` iniciar e finalizar de fato.
   - Em ações com `redirectTo` para outra URL, acionar `RouteTransitionBus.beginTo(dynamicRedirect)` antes de `router.push(...)`, mantendo o spinner contínuo do clique até a renderização da nova rota.
   - Em [`CandidatoLogoutButton.tsx`](../frontend/src/app/candidato/CandidatoLogoutButton.tsx) (onde o usuário já se encontra em `/candidato`), utilizar `refreshOnSuccess: true` sincronizado com `router.refresh()`.
2. **Padronizar Wizards de Edital, Upload de PDF e Menu Lateral:**
   - Encapsular `AsyncActivityBus.begin/end` diretamente em `PdfUploadClient.uploadAndAnalyze` ([`PdfUploadService.ts`](../frontend/src/domain/editais/PdfUploadService.ts)).
   - Em [`NovoEditalWizardClient.tsx`](../frontend/src/app/gestao/editais/novo/NovoEditalWizardClient.tsx) e [`EditarEditalClient.tsx`](../frontend/src/app/gestao/editais/%5Bcodigo%5D/editar/EditarEditalClient.tsx): acionar `RouteTransitionBus.beginTo(...)` nos redirecionamentos de gravação e envolver `router.refresh()` de `cadastrarOrgaoInline` em `useTransition`.
   - Em [`GestaoSidebarNav.tsx`](../frontend/src/app/gestao/GestaoSidebarNav.tsx): avaliar `pathname + search` ao sinalizar navegação ativa no menu lateral.

### Fase 3 — Cobertura 100% de `loading.tsx` nas 10 Sub-Rotas Irmãs de `/gestao/*`
Adicionar `loading.tsx` semânticos com `PageLoadingState` nos 10 segmentos filhos que ainda não possuíam boundary Suspense dedicado:
1. `frontend/src/app/gestao/login/loading.tsx`
2. `frontend/src/app/gestao/editais/loading.tsx`
3. `frontend/src/app/gestao/editais/novo/loading.tsx`
4. `frontend/src/app/gestao/editais/[codigo]/editar/loading.tsx`
5. `frontend/src/app/gestao/editais/[codigo]/historico/loading.tsx`
6. `frontend/src/app/gestao/inscricoes/loading.tsx`
7. `frontend/src/app/gestao/correcao-cega/loading.tsx`
8. `frontend/src/app/gestao/comissoes/loading.tsx`
9. `frontend/src/app/gestao/recursos/loading.tsx`
10. `frontend/src/app/gestao/convocacao/loading.tsx`

---

## 4. Critérios de Verificação e Qualidade
- Testes automatizados de contrato e unidade em `frontend/tests/`:
  - Ciclo completo do `RouteTransitionBus` (`<a onClick>`, navegação programática `beginTo`, `popstate` e encerramento apenas na chegada da rota);
  - Vinculação do `SuspenseActivityBeacon` em `PageLoadingState.tsx`;
  - Guarda anti-corrida em `useAsyncAction.ts` e integração nativa de `PdfUploadClient` com `AsyncActivityBus`;
  - Presença verificada de `loading.tsx` em todas as **19 árvores de rota** do App Router;
  - Aprovação integral em `npm test`, `npm run typecheck` e `npm run lint` com zero erros ou avisos.
