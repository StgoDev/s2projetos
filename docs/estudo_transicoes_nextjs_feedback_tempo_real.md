# Estudo Analítico — Rotas, Transições e Padrão Global de Feedback em Tempo Real (Next.js 15 + API Python)

## 1. Por que ocorria o "vácuo silencioso" entre o clique e a execução no Next.js App Router?

Na arquitetura da plataforma **s2projetos.com.br** (**Next.js 15 App Router + React Server Components + API Python/Django**), toda interação do usuário percorre **dois ciclos distintos**, e ambos exigem sinalização contínua:

```mermaid
sequenceDiagram
    actor U as Usuário (Candidato ou Operador)
    participant C as Navegador (Next.js Client)
    participant S as Next.js Server (SSR / BFF)
    participant P as API Python (Django + Postgres + MinIO)

    Note over U,P: Caso 1 — Transição de Rota (<Link> ou router.push)
    U->>C: Clica em um Link (ex.: /gestao/editais ou /candidato)
    C->>S: Pede o RSC Payload da nova rota
    S->>P: Busca dados ao vivo (dynamic = "force-dynamic", sem cache por LGPD!)
    Note right of U: ⚠️ DELAY SILENCIOSO SEM loading.tsx:<br/>Sem loading.tsx nem Top Progress Bar,<br/>a tela antiga ficava congelada até o Python responder!
    P-->>S: JSON autenticado
    S-->>C: HTML/RSC pronto
    C-->>U: Troca a tela de uma vez

    Note over U,P: Caso 2 — Ação Transacional (Botão + router.refresh())
    U->>C: Clica em "Homologar", "Deferir", "Entrar" ou "Confirmar Inscrição"
    C->>S: POST /api/... (BFF Next.js)
    S->>P: Transação PostgreSQL + Hash HMAC-SHA256
    P-->>S: 200 OK
    S-->>C: JSON OK -> finally { setOcupado(false) } -> router.refresh()
    Note right of U: ⚠️ SEGUNDO DELAY SILENCIOSO SEM useTransition:<br/>setOcupado(false) destravava o botão ANTES do router.refresh()<br/>terminar de recarregar os dados novos no servidor!
```

### As 4 causas técnicas exatas do delay sem retorno visual
1. **`dynamic = "force-dynamic"` obrigatório por segurança/LGPD:** páginas autenticadas (`/candidato/**` e `/gestao/**`) **não podem ser pré-cacheadas** para nunca vazar dados entre sessões. Portanto, a cada clique no menu lateral ou em um link, o Next.js aguarda o servidor consultar o Django (`requireStaffSession()` + query no PostgreSQL) **antes** de desenhar a nova página.
2. **Ausência de arquivos `loading.tsx` (React Suspense Streaming) nas rotas:** sem `loading.tsx`, o Next.js bloqueia a transição visual na tela anterior em vez de trocar imediatamente de rota mostrando um esqueleto/indicador *"Carregando dados no servidor..."*.
3. **Ausência de um Indicador Global de Transição de Rota (Top Progress Bar + Cápsula de Status):** cliques em `<Link>` no cabeçalho, nos cartões da Home, no menu lateral de `/gestao` ou em `Voltar à Lista` não acionavam barra superior nem indicador imediato.
4. **`router.push()` e `router.refresh()` são assíncronos no Next.js 15, enquanto `finally { setOcupado(false) }` rodava cedo demais:**
   - Em componentes cliente (`GestaoEditaisClient`, `CandidatoAuthTabs`, `StaffLoginForm`, `FormularioInscricaoClient`, `GestaoInscricoesClient`, `ComissoesSplitViewClient`, `CorrecaoCegaClient`, `GestaoRecursosSnapshotsClient`, `GestaoConvocacaoAuditoriaClient`), o botão voltava ao estado normal no instante em que o `fetch` terminava, **enquanto o `router.push()` ou `router.refresh()` ainda buscava a tela atualizada no backend** (ausência de `useTransition`). Além disso, botões em tabelas apenas ficavam `disabled` sem mudar o texto para *"Processando..."* nem exibir spinner.

---

## 2. Arquitetura Padrão do Sistema: Feedback Contínuo em 3 Camadas (OOP + SOLID)

Para manter o usuário **100% no controle em tempo real** em qualquer tela (desktop ou celular), a plataforma adota 3 camadas complementares:

### Camada 1 — Barra Superior Global + Cápsula Flutuante Discreta (`NavigationFeedbackProvider`)
- Intercepta automaticamente cliques em links internos (`<Link>`), submissões com redirecionamento e chamadas programáticas de transição:
  - **No primeiro milissegundo do clique (`0ms`):** acende uma barra de progresso fluida de `3px` no topo da janela + uma cápsula acessível discreta no canto superior direito: **`⟳ Sincronizando dados com o servidor...`** (`role="status"`, `aria-live="polite"`).
  - Assim que `pathname` + `searchParams` terminam de renderizar no Next.js, a barra completa `100%` e desaparece suavemente.

### Camada 2 — Streaming Instantâneo de Rotas com `loading.tsx` + `PageLoadingState`
- Uso de `loading.tsx` padronizados nas árvores do App Router:
  - [`frontend/src/app/loading.tsx`](../frontend/src/app/loading.tsx) (Portal Público);
  - [`frontend/src/app/editais/loading.tsx`](../frontend/src/app/editais/loading.tsx) e [`frontend/src/app/editais/[slug]/loading.tsx`](../frontend/src/app/editais/%5Bslug%5D/loading.tsx) (Consulta de Edital, Quadro de Cargos e Cronograma);
  - [`frontend/src/app/candidato/loading.tsx`](../frontend/src/app/candidato/loading.tsx) e [`frontend/src/app/candidato/inscrever/[slug]/loading.tsx`](../frontend/src/app/candidato/inscrever/%5Bslug%5D/loading.tsx) (Painel do Candidato e Ficha de Inscrição);
  - [`frontend/src/app/gestao/loading.tsx`](../frontend/src/app/gestao/loading.tsx) (Cobre instantaneamente todos os módulos internos `/gestao/**` mantendo o Sidebar lateral fixo e exibindo o estado estruturado *"Consultando base auditada e permissões..."* na área direita).

### Camada 3 — Padrão Universal para Ações de Backend (`AsyncActionButton` / `InlineSpinner` + `useTransition`)
- Cobertura integral do ciclo `fetch() -> router.refresh() / router.push()`:
  1. Exibe **spinner vetorial animado + verbo claro no gerúndio** (*"Autenticando acesso..."*, *"Homologando publicação..."*, *"Gerando protocolo oficial..."*, *"Deferindo isenção..."*, *"Verificando trilha HMAC..."*);
  2. Mantém o estado *"Atualizando tela..."* ativo **até que o `useTransition(() => router.refresh() / router.push())` conclua a atualização dos Server Components**;
  3. Em operações de backend mais longas (`> 2.5s`), exibe aviso tranquilizador para evitar cliques repetidos ou fechamento precoce da aba.

---

## 3. Mapa Completo de Superfícies Cobertas na Varredura

### A) Transições de Rota e Carregamento SSR (`15 rotas`)
| Grupo | Rotas Cobertas | Feedback Imediato ao Clicar |
| :--- | :--- | :--- |
| **Portal Público** | `/`, `/editais`, `/editais/[slug]` | Barra superior imediata + `loading.tsx` com skeleton institucional *"Carregando edital oficial, cargos e cronograma..."* |
| **Área do Candidato** | `/candidato`, `/candidato/inscrever/[slug]` | Barra superior + `loading.tsx` *"Verificando sessão segura e carregando seus protocolos..."* |
| **Gestão Interna** | `/gestao`, `/gestao/login`, `/gestao/editais`, `/gestao/editais/novo`, `/gestao/editais/[codigo]/editar`, `/gestao/editais/[codigo]/historico`, `/gestao/inscricoes`, `/gestao/correcao-cega`, `/gestao/comissoes`, `/gestao/recursos`, `/gestao/convocacao` | Feedback instantâneo no item clicado do Sidebar + barra superior + skeleton operacional dentro da área direita de `/gestao` |

### B) Ações Transacionais Cliente → Backend Python (`16 componentes` / `30+ botões`)

| Componente | Ações Auditadas | Padrão de Feedback |
| :--- | :--- | :--- |
| **1. [`GestaoEditaisClient.tsx`](../frontend/src/app/gestao/editais/GestaoEditaisClient.tsx)** | `Homologar Publicação`, `Abrir Inscrições`, `Liberar Janela Agora` | Spinner individual no botão clicado (*"Homologando..."*, *"Abrindo inscrições..."*, *"Liberando janela..."*) + `useTransition` no `router.refresh()`. |
| **2. [`GestaoInscricoesClient.tsx`](../frontend/src/app/gestao/inscricoes/GestaoInscricoesClient.tsx)** | `Emitir Lote CCI (Celery)`, `Deferir` e `Indeferir` isenção | Spinner por ação (*"Enfileirando lote CCI..."*, *"Deferindo..."*, *"Indeferindo..."*) + sincronização `useTransition`. |
| **3. [`ComissoesSplitViewClient.tsx`](../frontend/src/app/gestao/comissoes/ComissoesSplitViewClient.tsx)** | `Gerar URL Temporária Auditada (120s)`, `Deferir Enquadramento`, `Indeferir` | Spinner contextual (*"Gerando URL assinada..."*, *"Registrando parecer..."*) + transição sincronizada. |
| **4. [`CorrecaoCegaClient.tsx`](../frontend/src/app/gestao/correcao-cega/CorrecaoCegaClient.tsx)** | `Gerar Envelopes Cegos`, `Assinar Abertura de Envelopes`, `Salvar Nota` | Spinner por linha/cargo (*"Gerando malote..."*, *"Abrindo envelopes..."*, *"Salvando nota..."*) + `useTransition`. |
| **5. [`GestaoRecursosSnapshotsClient.tsx`](../frontend/src/app/gestao/recursos/GestaoRecursosSnapshotsClient.tsx)** | `Publicar Gabarito`, `Gerar Snapshot`, `Deferir`/`Indeferir` recurso | Indicador claro por operação (*"Publicando gabarito..."*, *"Calculando classificação e hash..."*, *"Registrando julgamento..."*). |
| **6. [`GestaoConvocacaoAuditoriaClient.tsx`](../frontend/src/app/gestao/convocacao/GestaoConvocacaoAuditoriaClient.tsx)** | `Gerar Lote de Convocação`, `Exportar Dossiê Privado RH`, `Apto Posse`, `Desistência`, `Fim de Fila`, `Verificar Integridade da Cadeia` | Feedback explícito em cada um dos 6 botões + `useTransition`. |
| **7. [`CandidatoAuthTabs.tsx`](../frontend/src/app/candidato/CandidatoAuthTabs.tsx)** | `Entrar na Área do Candidato`, `Concluir Cadastro` | Mantém *"Autenticando e abrindo seu painel..."* com spinner ativo durante toda a transição de rota. |
| **8. [`StaffLoginForm.tsx`](../frontend/src/app/gestao/login/StaffLoginForm.tsx)** | `Entrar na Gestão Interna` | Mantém *"Validando credenciais e abrindo painel..."* com spinner até `/gestao` renderizar. |
| **9. [`FormularioInscricaoClient.tsx`](../frontend/src/app/candidato/FormularioInscricaoClient.tsx)** | `Confirmar e Gerar Protocolo de Inscrição` (+ upload opcional de PDF de Títulos) | Status claro por etapa (*"1/2 Registrando inscrição..."* → *"2/2 Enviando PDF de títulos..."* → *"Abrindo comprovante..."*). |
| **10. [`DocumentoUploadBox.tsx`](../frontend/src/app/candidato/DocumentoUploadBox.tsx) & [`VerificacaoCandidatoCard.tsx`](../frontend/src/app/candidato/VerificacaoCandidatoCard.tsx)** | Upload/remoção de documentos, foto 3x4 e documento oficial com foto | Spinner inline + manutenção do status *"Atualizando painel..."* até o `router.refresh()` concluir. |
| **11. [`CandidatoLogoutButton.tsx`](../frontend/src/app/candidato/CandidatoLogoutButton.tsx) & [`StaffLogoutButton.tsx`](../frontend/src/app/gestao/StaffLogoutButton.tsx)** | Encerramento de sessão | Mantém spinner *"Encerrando sessão..."* até a tela de login carregar. |
| **12. [`NovoEditalWizardClient.tsx`](../frontend/src/app/gestao/editais/novo/NovoEditalWizardClient.tsx) & [`EditarEditalClient.tsx`](../frontend/src/app/gestao/editais/%5Bcodigo%5D/editar/EditarEditalClient.tsx)** | `PdfUploadStatusBar`, `CertameSaveStatusBar` e `Cadastrar e Selecionar Órgão` | Progresso percentual por etapas e feedback contextual junto ao botão acionado. |

---

## 4. Governança Permanente em `.agents/`

Para garantir que toda nova tela ou manutenção futura preserve este padrão:
- **Regra Permanente:** [`.agents/rules/06-realtime-feedback-navigation-ux.md`](../.agents/rules/06-realtime-feedback-navigation-ux.md) (`trigger: always_on`);
- **Diretriz Raiz:** [`AGENTS.md`](../AGENTS.md) e [`.agents/plugins/s2projetos-agents/agents/frontend-nextjs.md`](../.agents/plugins/s2projetos-agents/agents/frontend-nextjs.md).
