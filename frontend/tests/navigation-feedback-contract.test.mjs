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
  const css = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/globals.css"),
    "utf-8"
  );

  assert.match(tracker, /export class AsyncOperationState/);
  assert.match(tracker, /export class InternalLinkClassifier/);
  assert.match(btn, /aria-busy=\{loading\}/);
  assert.match(bar, /role="status"/);
  assert.match(bar, /aria-live="polite"/);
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

test("RootLayout inclui NavigationFeedbackBar global e todas as 6 árvores de rota possuem loading.tsx com PageLoadingState", () => {
  const rootLayout = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/layout.tsx"),
    "utf-8"
  );
  assert.match(rootLayout, /NavigationFeedbackBar/);

  const requiredLoadingBoundaries = [
    "../src/app/loading.tsx",
    "../src/app/editais/loading.tsx",
    "../src/app/editais/[slug]/loading.tsx",
    "../src/app/candidato/loading.tsx",
    "../src/app/candidato/inscrever/[slug]/loading.tsx",
    "../src/app/gestao/loading.tsx",
  ];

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

  const interactiveModules = [
    "../src/app/candidato/CandidatoAuthTabs.tsx",
    "../src/app/candidato/CandidatoLogoutButton.tsx",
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
  ];

  for (const rel of interactiveModules) {
    const content = fs.readFileSync(path.resolve(import.meta.dirname, rel), "utf-8");
    assert.match(content, /useAsyncAction/, `Módulo ${rel} deve usar useAsyncAction`);
  }
});
