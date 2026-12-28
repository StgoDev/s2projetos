---
trigger: always_on
---

# Regra 07 — Padrão Oficial Único de Notificações Suspensas (`SuspendedNotice` + `SystemNotice`)

Na plataforma **s2projetos.com.br**, **toda notificação ao usuário deve ser obrigatoriamente suspensa na janela visível (`SuspendedNotice`)**. Este é o padrão único e universal do sistema para todos os perfis de público (candidatos em celulares/computadores, cidadãos e operadores da Gestão Interna).

## 1. Proibição Absoluta de Notificações Estáticas ou Nativas
- **Proibido usar banners estáticos de notificação:** nunca renderize `<div className="alert-error">`, `<div className="alert-success">` ou equivalentes presos no fluxo estático da página para comunicar erros, validações, confirmações de ações, alertas ou instruções de redirecionamento.
- **Proibido usar `window.alert()` / `window.confirm()`:** toda interação de aviso usa `SuspendedNotice` (e toda confirmação destrutiva usa `ConfirmActionModal` conforme Regra 05).
- **Proibido auto-fechamento por temporizador (`Zero Auto-Close Timer`):** notificações **nunca** podem fechar sozinhas via `setTimeout` ou `setInterval`. Elas permanecem suspensas na tela até ação explícita do usuário (`Entendi, fechar...`, botão de atalho guiado, `✕` ou tecla `Escape`).

## 2. Arquitetura OOP e Host Global (`SystemNotice`, `SystemNoticeBus` e `SuspendedNotice`)
1. **Categorias Oficiais (`SystemNotice` em `frontend/src/domain/ui/SystemNotice.ts`):**
   - `SystemNotice.error(message, options)` (`ERROR` — cabeçalho vermelho escuro `#7f1d1d`, texto `#ffffff`, contraste `11.1:1`, orientação automática via `NoticeGuidanceResolver`);
   - `SystemNotice.success(message, options)` (`SUCCESS` — cabeçalho verde institucional `#14532d`, texto `#ffffff`);
   - `SystemNotice.warning(message, options)` (`WARNING` — cabeçalho âmbar escuro `#92400e`, texto `#ffffff`);
   - `SystemNotice.help(message, options)` (`HELP` — cabeçalho azul institucional `var(--primary)` `#0b4f6c`, texto `#ffffff`, ícone `?` e bloco `Passo a passo:` com atalhos guiados).
2. **Dois Modos Padronizados de Acionamento:**
   - **Declarativo no componente:** `<SuspendedNotice notice={notice} onDismiss={...} />` (ou `<InitialSuspendedNotice ... />` em Server Components);
   - **Global via Barramento OOP:** `SystemNoticeBus.publish(SystemNotice.error(...))` (renderizado automaticamente pelo `<GlobalSuspendedNoticeHost />` montado no `RootLayout`).
3. **Ergonomia Visual e Preservação de Rolagem Inegociáveis:**
   - Renderização sempre via `createPortal(..., document.body)` com `position: fixed` (`z-index: 10040`) e borda padronizada dos cards do sistema (`border: 1px solid var(--border);`);
   - **Zero salto de rolagem:** abrir ou fechar uma notificação suspensa **nunca** pode deslocar `window.scrollY` nem perder dados digitados no formulário (a rolagem só ocorre quando o usuário clica voluntariamente em um botão de atalho guiado, como *`↑ Ir Direto para o Campo com Erro`* ou *`Criar Meu Cadastro Agora`*).

## 3. Higiene de Estado Efêmero, Limpeza Automática de URL e Exclusividade (`Zero Ghost Memory`)
1. **Proibição de Persistir Erro na URL (`Zero Error State in URL`):**
   - Consultas que retornem erro (`400`, `404`, `422`, `500`) ou campos esvaziados pelo usuário **nunca** podem gravar ou manter parâmetros de busca na URL (ex.: `?protocolo=INVALIDO`). Utilize `TransientUrlParamsCleaner.removeParams(...)` para limpar imediatamente qualquer parâmetro inválido.
2. **Consumo Único ao Fechar (`Consume-On-Dismiss`):**
   - Parâmetros de URL transitórios usados para acionar avisos pós-redirecionamento ou consulta (`protocolo`, `novo_protocolo`, `acesso_restrito`, `criado`, `editado`) **devem ser removidos automaticamente da barra de endereços** via `TransientUrlParamsCleaner` assim que o usuário fechar a notificação (sem reload e sem mover `window.scrollY`), impedindo que o aviso reapareça por "memória fantasma" em `F5` ou cliques seguintes.
3. **Isolamento ao Trocar de Fluxo (`Flow Context Reset`):**
   - Iniciar uma nova intenção de fluxo na página (ex.: clicar em *"Cadastrar / Entrar para se Inscrever"*) deve limpar automaticamente parâmetros e estados órfãos de consultas anteriores (`protocolo`).
4. **Exclusividade Global de Notificação Ativa (`ActiveNoticeArbitrator`):**
   - No máximo **1 única `SuspendedNotice`** pode permanecer aberta na tela por vez. A abertura de uma nova notificação encerra automaticamente qualquer notificação anterior aberta por outro componente na mesma página, sendo estritamente proibido empilhar dois modais suspensos simultâneos (ex.: Ajuda + Erro).
5. **Botão Explícito de Limpeza de Input e Memória (`ClearableInput` + Ação `Limpar`):**
   - Todo campo de consulta, protocolo, busca ou filtro na plataforma deve oferecer **botão explícito de limpeza de input** (`ClearableInput` com `✕` acessível dentro do campo e botão `Limpar` na barra de ação quando preenchido) que, em 1 clique, apague o valor digitado, zere resultados/erros anteriores em memória, remova o parâmetro correspondente da URL (`TransientUrlParamsCleaner`) e devolva o foco ao input com `preventScroll: true`.
