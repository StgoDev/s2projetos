import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("Núcleo OOP AsyncFeedbackTracker e componentes acessíveis AsyncActionButton/ProcessingNoticeBar implementam a Regra 06", () => {
  const tracker = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/domain/ui/AsyncFeedbackTracker.ts"),
    "utf-8"
  );
  const btn = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/AsyncActionButton.tsx"),
    "utf-8"
  );
  const bar = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/ProcessingNoticeBar.tsx"),
    "utf-8"
  );
  const navBar = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/NavigationFeedbackBar.tsx"),
    "utf-8"
  );
  const pageLoading = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/PageLoadingState.tsx"),
    "utf-8"
  );
  const beacon = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/SuspenseActivityBeacon.tsx"),
    "utf-8"
  );
  const css = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/globals.css"),
    "utf-8"
  );

  assert.match(tracker, /export class AsyncOperationState/);
  assert.match(tracker, /export class AsyncActivityBus/);
  assert.match(tracker, /export class RouteTransitionBus/);
  assert.match(tracker, /export class InternalLinkClassifier/);
  assert.match(pageLoading, /SuspenseActivityBeacon/);
  assert.match(beacon, /AsyncActivityBus\.begin/);
  assert.match(beacon, /AsyncActivityBus\.end/);
  assert.match(btn, /aria-busy=\{loading\}/);
  assert.match(bar, /role="status"/);
  assert.match(bar, /aria-live="polite"/);
  assert.match(navBar, /useSyncExternalStore/);
  assert.match(navBar, /AsyncActivityBus\.subscribe/);
  assert.match(navBar, /RouteTransitionBus\.subscribe/);
  assert.match(navBar, /addEventListener\("popstate"/);
  assert.match(navBar, /role="progressbar"/);
  assert.match(navBar, /center-nav-loader-backdrop/);
  assert.match(navBar, /center-nav-spinner/);
  assert.doesNotMatch(navBar, /Carregando página\.\.\./);
  assert.match(css, /--loading-accent:\s*#7f1d1d/);
  assert.match(css, /\.center-nav-spinner/);

  // Quando executado na raiz do monorepo (fora do container /app), valida também a Regra 06 em .agents
  const rulePath = path.resolve(
    import.meta.dirname,
    "../../.agents/rules/06-realtime-feedback-navigation-ux.md"
  );
  if (fs.existsSync(rulePath)) {
    const ruleContent = fs.readFileSync(rulePath, "utf-8");
    assert.match(ruleContent, /trigger:\s*always_on/);
  }
});

test("RootLayout inclui NavigationFeedbackBar global e todas as 19 árvores de rota possuem loading.tsx com PageLoadingState", () => {
  const rootLayout = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/layout.tsx"),
    "utf-8"
  );
  assert.match(rootLayout, /NavigationFeedbackBar/);

  const requiredLoadingBoundaries = [
    "../src/app/loading.tsx",
    "../src/app/editais/loading.tsx",
    "../src/app/editais/[slug]/loading.tsx",
    "../src/app/noticias/loading.tsx",
    "../src/app/noticias/[slug]/loading.tsx",
    "../src/app/candidato/loading.tsx",
    "../src/app/candidato/inscrever/[slug]/loading.tsx",
    "../src/app/gestao/loading.tsx",
    "../src/app/gestao/login/loading.tsx",
    "../src/app/gestao/editais/loading.tsx",
    "../src/app/gestao/editais/novo/loading.tsx",
    "../src/app/gestao/editais/[codigo]/editar/loading.tsx",
    "../src/app/gestao/editais/[codigo]/historico/loading.tsx",
    "../src/app/gestao/inscricoes/loading.tsx",
    "../src/app/gestao/correcao-cega/loading.tsx",
    "../src/app/gestao/comissoes/loading.tsx",
    "../src/app/gestao/recursos/loading.tsx",
    "../src/app/gestao/convocacao/loading.tsx",
    "../src/app/gestao/marketing/loading.tsx",
  ];

  assert.equal(requiredLoadingBoundaries.length, 19);

  for (const rel of requiredLoadingBoundaries) {
    const abs = path.resolve(import.meta.dirname, rel);
    assert.ok(fs.existsSync(abs), `Boundary de streaming ausente: ${rel}`);
    const content = fs.readFileSync(abs, "utf-8");
    assert.match(content, /PageLoadingState/);
  }
});

test("useAsyncAction utiliza useTransition para cobrir router.refresh / router.push e todos os módulos interativos o adotam", () => {
  const hookContent = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/hooks/useAsyncAction.ts"),
    "utf-8"
  );
  assert.match(hookContent, /useTransition/);
  assert.match(hookContent, /REFRESHING_VIEW/);
  assert.match(hookContent, /transitionEnteredRef/);
  assert.match(hookContent, /RouteTransitionBus\.beginTo/);
  assert.match(hookContent, /AsyncActivityBus\.begin/);
  assert.match(hookContent, /AsyncActivityBus\.end/);

  const pdfServiceContent = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/domain/editais/PdfUploadService.ts"),
    "utf-8"
  );
  assert.match(pdfServiceContent, /AsyncActivityBus\.begin/);
  assert.match(pdfServiceContent, /AsyncActivityBus\.end/);

  const interactiveModules = [
    "../src/app/candidato/CandidatoAuthTabs.tsx",
    "../src/app/candidato/CandidatoLogoutButton.tsx",
    "../src/app/candidato/ConsultaProtocoloCard.tsx",
    "../src/app/candidato/DadosCadastraisContatoEnderecoCard.tsx",
    "../src/app/candidato/FormularioInscricaoClient.tsx",
    "../src/app/candidato/DocumentoUploadBox.tsx",
    "../src/app/candidato/VerificacaoCandidatoCard.tsx",
    "../src/app/gestao/login/StaffLoginForm.tsx",
    "../src/app/gestao/StaffLogoutButton.tsx",
    "../src/app/gestao/editais/GestaoEditaisClient.tsx",
    "../src/app/gestao/inscricoes/GestaoInscricoesClient.tsx",
    "../src/app/gestao/correcao-cega/CorrecaoCegaClient.tsx",
    "../src/app/gestao/comissoes/ComissoesSplitViewClient.tsx",
    "../src/app/gestao/recursos/GestaoRecursosSnapshotsClient.tsx",
    "../src/app/gestao/convocacao/GestaoConvocacaoAuditoriaClient.tsx",
    "../src/components/EditalSsrPreviewBar.tsx",
  ];

  for (const rel of interactiveModules) {
    const content = fs.readFileSync(path.resolve(import.meta.dirname, rel), "utf-8");
    assert.match(content, /useAsyncAction/, `Módulo ${rel} deve usar useAsyncAction`);
  }

  // Wizards de criação/edição de edital também acionam AsyncActivityBus e RouteTransitionBus na tela global de processando
  for (const wizRel of [
    "../src/app/gestao/editais/novo/NovoEditalWizardClient.tsx",
    "../src/app/gestao/editais/[codigo]/editar/EditarEditalClient.tsx",
  ]) {
    const wizContent = fs.readFileSync(path.resolve(import.meta.dirname, wizRel), "utf-8");
    assert.match(wizContent, /AsyncActivityBus\.begin/);
    assert.match(wizContent, /RouteTransitionBus\.beginTo/);
  }
});

function collectTsxFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

test("Regra 06: Proibição absoluta de formulários HTML síncronos (<form action=... method=get|post>) com reload de página", () => {
  const appRoot = path.resolve(import.meta.dirname, "../src/app");
  const allFiles = collectTsxFiles(appRoot);

  for (const filePath of allFiles) {
    const content = fs.readFileSync(filePath, "utf-8");
    assert.doesNotMatch(
      content,
      /<form\b[^>]*\baction\s*=/i,
      `Formulário HTML síncrono com reload proibido encontrado em ${filePath}`
    );
    assert.doesNotMatch(
      content,
      /<form\b[^>]*\bmethod\s*=\s*["'](get|post)["']/i,
      `Formulário HTML síncrono method=get|post proibido encontrado em ${filePath}`
    );
  }

  const bffProtocolo = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/api/candidato/protocolo/[protocolo]/route.ts"
    ),
    "utf-8"
  );
  assert.match(bffProtocolo, /private, no-store, max-age=0/);
});
