---
trigger: always_on
---

# Regra 06 — Feedback Contínuo em Tempo Real para Transições de Rota e Ações de Backend (Next.js App Router)

O usuário da plataforma **s2projetos.com.br** (candidato, cidadão ou operador administrativo) **deve estar sempre no controle e informado sobre o que está acontecendo no servidor**. Nenhuma transição de rota ou chamada ao backend Python pode deixar a interface muda, congelada ou sem indicação visual de processamento.

## 1. Arquitetura Obrigatória de Feedback em 3 Camadas

1. **Camada 1 — Transição Global de Navegação (`NavigationFeedbackBar`):**
   - O `RootLayout` deve manter ativo o indicador global de transição de rotas (`NavigationFeedbackBar`) para sinalizar no primeiro instante (`<= 100ms`) qualquer clique em `<Link>` interno com barra superior de progresso e aviso acessível (`role="status"`, `aria-live="polite"`).
2. **Camada 2 — Streaming Instantâneo de Rotas (`loading.tsx` + `PageLoadingState`):**
   - Todo grupo de rotas SSR ou `dynamic = "force-dynamic"` (`/`, `/editais`, `/editais/[slug]`, `/candidato`, `/candidato/inscrever/[slug]`, `/gestao` e novas árvores de rota que consultem o backend) **deve obrigatoriamente** possuir `loading.tsx` semântico utilizando `PageLoadingState` para impedir que a tela anterior permaneça congelada aguardando resposta da API Python.
3. **Camada 3 — Cobertura Integral de Ações Assíncronas (`useAsyncAction` + `AsyncActionButton` / `InlineSpinner`):**
   - **Proibição de `setBusy(false)` precoce antes de `router.push` ou `router.refresh`:** no Next.js 15 App Router, `router.push()` e `router.refresh()` são assíncronos. É proibido liberar o botão no `finally` imediatamente após o `fetch()` enquanto a nova árvore RSC ainda está carregando. Utilize sempre `useTransition` (encapsulado em `useAsyncAction`) para manter o estado de processamento ativo até a tela refletir os novos dados.
   - **Feedback Contextual por Botão (`actionKey`):** em tabelas, listas ou cards com múltiplas ações, cada botão acionado deve exibir `InlineSpinner` + verbo claro no gerúndio (ex.: *"Homologando..."*, *"Deferindo..."*, *"Autenticando..."*, *"Gerando protocolo..."*) e atributo `aria-busy="true"`, nunca deixando o botão apenas opaco/`disabled` sem texto explicativo.
   - **Operações Demoradas (`> 2.5s`) e Uploads:** uploads de arquivos devem exibir barra percentual por etapas (`PdfUploadStatusBar` / status de envio), e transações longas devem exibir aviso claro de processamento em andamento no servidor.
