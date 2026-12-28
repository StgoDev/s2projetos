---
trigger: always_on
---

# Regra 06 — Feedback Contínuo em Tempo Real para Transições de Rota e Ações de Backend (Next.js App Router)

O usuário da plataforma **s2projetos.com.br** (candidato, cidadão ou operador administrativo) **deve estar sempre no controle e informado sobre o que está acontecendo no servidor**. Nenhuma transição de rota ou chamada ao backend Python pode deixar a interface muda, congelada ou sem indicação visual de processamento.

## 1. Arquitetura Obrigatória de Ações 100% Assíncronas e Feedback em 3 Camadas

0. **Regra Inegociável — Ações 100% Assíncronas (Proibição de `<form action="..." method="get|post">` com Reload):**
   - **Toda ação interativa do sistema** (consultas de protocolo, pesquisas/validações no servidor, login/logout, cadastros, uploads e atos administrativos) **deve ser executada de forma assíncrona** no cliente (`e.preventDefault()` + `fetch()` via BFF + `useAsyncAction`).
   - É **estritamente proibido** utilizar formulários HTML síncronos (`<form action="..." method="get">` ou `method="post"`) que provoquem recarregamento completo da página (*full page reload*) e joguem a rolagem do usuário de volta para o topo (`scrollY = 0`).
1. **Camada 1 — Tela Global de Processando para Navegação e Ações Assíncronas (`NavigationFeedbackBar` + `AsyncActivityBus`):**
   - O `RootLayout` mantém ativo o overlay global `NavigationFeedbackBar` (barra superior `#7f1d1d` + animação centralizada `.center-nav-loader-backdrop` / `.center-nav-spinner`), que **deve aparecer automaticamente tanto em transições de rota quanto durante qualquer ação assíncrona em execução** (conectado ao barramento OOP `AsyncActivityBus` acionado por `useAsyncAction` e fluxos de gravação/upload), transmitindo credibilidade visual imediata sem deslocar a rolagem da tela.
2. **Camada 2 — Streaming Instantâneo de Rotas (`loading.tsx` + `PageLoadingState`):**
   - Todo grupo de rotas SSR ou `dynamic = "force-dynamic"` (`/`, `/editais`, `/editais/[slug]`, `/candidato`, `/candidato/inscrever/[slug]`, `/gestao` e novas árvores de rota que consultem o backend) **deve obrigatoriamente** possuir `loading.tsx` semântico utilizando `PageLoadingState` para impedir que a tela anterior permaneça congelada aguardando resposta da API Python.
3. **Camada 3 — Cobertura Integral de Ações Assíncronas (`useAsyncAction` + `AsyncActionButton` / `InlineSpinner`):**
   - **Proibição de `setBusy(false)` precoce antes de `router.push` ou `router.refresh`:** no Next.js 15 App Router, `router.push()` e `router.refresh()` são assíncronos. É proibido liberar o botão ou encerrar a tela de processando no `finally` imediatamente após o `fetch()` enquanto a nova árvore RSC ainda está carregando. Utilize sempre `useTransition` (encapsulado em `useAsyncAction`) + `AsyncActivityBus` para manter a tela de processando ativa até os novos dados aparecerem.
   - **Feedback Contextual por Botão (`actionKey`):** em tabelas, listas ou cards com múltiplas ações, cada botão acionado deve exibir `InlineSpinner` + verbo claro no gerúndio (ex.: *"Consultando protocolo..."*, *"Homologando..."*, *"Deferindo..."*, *"Autenticando..."*, *"Gerando protocolo..."*) e atributo `aria-busy="true"`, nunca deixando o botão apenas opaco/`disabled` sem texto explicativo.
   - **Operações Demoradas (`> 2.5s`) e Uploads:** uploads de arquivos devem exibir barra percentual por etapas (`PdfUploadStatusBar` / status de envio) em conjunto com o indicador global, e transações longas devem exibir aviso claro de processamento em andamento no servidor.

## 2. Padrão Obrigatório de Notificações Suspensas Persistentes (`SuspendedNotice` + `SystemNotice`)

Como a plataforma atende múltiplos perfis de público (candidatos em smartphones, cidadãos em formulários extensos e operadores administrativos em tabelas longas), **nenhum erro de validação, falha de API ou confirmação relevante de ação pode ficar escondido no topo estático da página fora do campo de visão do botão acionado**:

1. **Sempre Visível na Janela Atual (`position: fixed`) e Zero Rolagem Automática da Tela:**
   - Utilize obrigatoriamente `SuspendedNotice` (renderizado via Portal em `document.body` com `border: 1px solid var(--border);` padronizada dos cards do sistema) alimentado pelo *Value Object* `SystemNotice` (`frontend/src/domain/ui/SystemNotice.ts`).
   - É proibido renderizar `<div className="alert-error">` estático no topo da página como único canal de erro de formulários ou ações de tabela.
   - **Preservação estrita da posição de rolagem:** ao detectar erro e abrir (ou fechar) a notificação suspensa, a tela **deve permanecer exatamente no local onde o usuário clicou** (proibido disparar `scrollIntoView` automático ao falhar ou deslocar o `window.scrollY`; a rolagem só ocorre se o usuário clicar explicitamente em um atalho como *Ir Direto para o Campo com Erro*).
2. **Proibição Absoluta de Auto-Fechamento por Tempo (`Zero Auto-Close Timer`):**
   - Notificações de erro, alerta ou confirmação de ato **nunca podem fechar sozinhas com `setTimeout`**.
   - A notificação deve permanecer suspensa na tela até que o próprio usuário execute uma ação explícita de ciência (`Entendi, fechar aviso`, botão de ação orientativa como *Ir Direto para o Campo*, botão `✕` ou tecla `Escape`), preservando intactos todos os dados já preenchidos no formulário.
3. **Contraste Institucional, Categorias (`ERROR`, `SUCCESS`, `WARNING`, `HELP`) e Acessibilidade (WCAG 2.1 AA):**
   - Cabeçalho de alto contraste com `border: 1px solid var(--border);` no card:
     - `ERROR`: vermelho escuro institucional `#7f1d1d` com texto `#ffffff` (`11.1:1`);
     - `SUCCESS`: verde institucional `#14532d` com texto `#ffffff`;
     - `WARNING`: âmbar escuro `#92400e` com texto `#ffffff`;
     - `HELP` (`SystemNotice.help`): azul institucional `#0b4f6c` com texto `#ffffff` (`8.9:1`) e ícone `?` para orientações de fluxo (ex.: `?inscrever=...`) e botões contextuais **`? Ajuda`**, oferecendo atalhos guiados diretos quando aplicável.
   - É proibido deixar instruções de redirecionamento/fluxo (como *"Quase lá! Identifique-se abaixo..."*) presas apenas no topo estático da página ou usar `<Link>` para a mesma URL atual sem abrir orientação suspensa visível ao usuário.
   - Toda mensagem deve apresentar **o motivo/contexto claro** e **a orientação prática do próximo passo** (`NoticeGuidanceResolver` / `Passo a passo`), com `role="alertdialog"` e foco seguro no botão de fechamento sem deslocar `window.scrollY`.
