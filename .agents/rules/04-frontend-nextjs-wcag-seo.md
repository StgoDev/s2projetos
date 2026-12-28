---
trigger: glob
globs: "**/frontend/**/*.ts, **/frontend/**/*.tsx"
---

# Regra 04 — Padrões Frontend (Next.js App Router, WCAG/e-MAG e SEO)

- **Acessibilidade Obrigatória (WCAG 2.1 Nível AA & e-MAG 3.1):**
  - Idioma raiz `<html lang="pt-BR">` e link de salto visível ao foco para `#conteudo-principal`, busca e rodapé.
  - HTML semântico estrito (`header`, `nav`, `main`, `section`, `footer`, hierarquia `h1..h6` sem saltos), labels explícitos em todos os inputs de inscrição/recurso (`htmlFor` + `aria-describedby` para erros e prazos).
  - Contraste mínimo `4.5:1` para texto normal e `3:1` para texto grande/componentes gráficos; navegação 100% operável por teclado com `:focus-visible` nítido (nunca `outline: none` sem substituto).
  - Contadores regressivos de prazo recursal/inscrição não podem depender apenas de cor nem inundar leitores de tela (`aria-live="polite"` apenas em marcos relevantes como 15min, 5min, 1min e encerramento).
- **SEO & SSR para Editais Públicos:**
  - Páginas públicas de concursos e editais (`/concursos/[slug]`, `/editais/[codigo]`) devem usar Server Components (SSR/ISR com revalidação sob demanda ao publicar retificação), metadados OpenGraph, URL canônica e dados estruturados JSON-LD, exibindo claramente versão vigente, histórico de retificações e hash `SHA-256` oficial de cada PDF.
- **Segurança e Isolamento de Cache (Zero Vazamento de PII):**
  - Rotas autenticadas (`/candidato/**`, `/banca/**`, `/auditoria/**`) devem forçar `dynamic = "force-dynamic"` e `Cache-Control: private, no-store, max-age=0`.
  - Nunca armazene tokens sensíveis, CPF, laudos ou respostas de recursos em `localStorage`; prefira cookies `HttpOnly`, `Secure`, `SameSite=Lax/Strict`.
- **Ações 100% Assíncronas, Tela Global de Processando e Transições (Regra 06):**
  - É proibido usar `<form action="..." method="get|post">` com recarregamento completo de página; toda consulta, busca ou mutação deve ser assíncrona via Client Component (`fetch` na BFF + `useAsyncAction`).
  - Toda ação assíncrona deve acionar automaticamente a tela global de processando (`AsyncActivityBus` + `NavigationFeedbackBar`) além do `AsyncActionButton`/`InlineSpinner` (`aria-busy="true"`), usando `useTransition` para cobrir `router.push()`/`router.refresh()` até o término real da atualização da tela.
  - Toda nova árvore de rotas SSR/`force-dynamic` exige `loading.tsx` (`PageLoadingState`).
- **Notificações Suspensas de Erro, Confirmação e Ajuda com Fechamento Exclusivo pelo Usuário (Regra 06 §2 & Regra 07):**
  - Todo retorno de erro (`ERROR`), validação, confirmação de ação (`SUCCESS`) ou orientação contextual/ajuda (`HELP` via `SystemNotice.help`) deve usar `SuspendedNotice` + `SystemNotice` (`position: fixed` na viewport, borda `1px solid var(--border)`, cabeçalhos `#7f1d1d` / `#14532d` / `#0b4f6c`, orientação clara do próximo passo e fechamento **exclusivamente manual pelo usuário**, sendo proibido auto-close por `setTimeout` ou banners estáticos escondidos no topo da página).
  - Campos de consulta, protocolo ou busca devem utilizar `ClearableInput` + botão explícito de limpeza (`Limpar`), zerando simultaneamente o input, o estado em memória e o query param transitório da URL (`TransientUrlParamsCleaner`).
