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
- **Feedback em Tempo Real e Transições Assíncronas (Regra 06):**
  - Toda nova árvore de rotas SSR/`force-dynamic` exige `loading.tsx` (`PageLoadingState`), e toda ação cliente que chame `fetch()` seguido de `router.push()` ou `router.refresh()` deve usar `useAsyncAction` (`useTransition`) + `AsyncActionButton`/`InlineSpinner` (`aria-busy="true"`) para nunca destravar o botão antes da re-renderização completa dos Server Components.
