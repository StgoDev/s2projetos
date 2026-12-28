import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("Núcleo OOP SystemNotice e componente SuspendedNotice seguem Regra 06 §2 (viewport-fixed e zero auto-close)", () => {
  const domain = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/domain/ui/SystemNotice.ts"),
    "utf-8"
  );
  const component = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/SuspendedNotice.tsx"),
    "utf-8"
  );
  const css = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/globals.css"),
    "utf-8"
  );

  assert.match(domain, /export class NoticeGuidanceResolver/);
  assert.match(domain, /export class SystemNotice/);
  assert.match(domain, /Entendi, fechar aviso/);

  // Deve ser renderizado via Portal em document.body e preservar posição de rolagem (window.scrollY)
  assert.match(component, /createPortal\(/);
  assert.match(component, /role="alertdialog"/);
  assert.match(component, /event\.key === "Escape"/);
  assert.match(component, /preventScroll:\s*true/);
  assert.match(component, /window\.scrollY/);
  assert.match(component, /export function InitialSuspendedNotice/);

  // PROIBIÇÃO ABSOLUTA de auto-fechamento por temporizador (setTimeout / setInterval)
  assert.doesNotMatch(
    component,
    /setTimeout|setInterval/,
    "SuspendedNotice NUNCA deve fechar automaticamente por temporizador"
  );

  // Estilos viewport-fixed, borda padrão `border: 1px solid var(--border);` do sistema e cabeçalho #7f1d1d
  assert.match(css, /\.suspended-notice-viewport\s*\{[\s\S]*?position:\s*fixed/);
  assert.match(css, /\.suspended-notice-card\s*\{[\s\S]*?border:\s*1px solid var\(--border\);/);
  assert.doesNotMatch(css, /\.suspended-notice-card-error\s*\{[\s\S]*?border/);
  assert.match(css, /\.suspended-notice-header-error\s*\{[\s\S]*?background:\s*#7f1d1d/);

  // Quando executado fora do container /app, valida governança em AGENTS.md e Regra 06
  const rulePath = path.resolve(
    import.meta.dirname,
    "../../.agents/rules/06-realtime-feedback-navigation-ux.md"
  );
  if (fs.existsSync(rulePath)) {
    const ruleContent = fs.readFileSync(rulePath, "utf-8");
    assert.match(ruleContent, /SuspendedNotice/);
    assert.match(ruleContent, /Zero Auto-Close Timer/);
  }

  const agentsPath = path.resolve(import.meta.dirname, "../../AGENTS.md");
  if (fs.existsSync(agentsPath)) {
    const agentsContent = fs.readFileSync(agentsPath, "utf-8");
    assert.match(agentsContent, /SuspendedNotice/);
  }
});

test("Todas as superfícies do Candidato e da Gestão Interna adotam SuspendedNotice sem banners alert-error estáticos", () => {
  const migratedSurfaces = [
    "../src/app/candidato/CandidatoAuthTabs.tsx",
    "../src/app/candidato/ConsultaProtocoloCard.tsx",
    "../src/app/candidato/FormularioInscricaoClient.tsx",
    "../src/app/candidato/VerificacaoCandidatoCard.tsx",
    "../src/app/candidato/DocumentoUploadBox.tsx",
    "../src/app/candidato/page.tsx",
    "../src/app/gestao/login/StaffLoginForm.tsx",
    "../src/app/gestao/page.tsx",
    "../src/app/gestao/editais/GestaoEditaisClient.tsx",
    "../src/app/gestao/editais/novo/NovoEditalWizardClient.tsx",
    "../src/app/gestao/editais/[codigo]/editar/EditarEditalClient.tsx",
    "../src/app/gestao/inscricoes/GestaoInscricoesClient.tsx",
    "../src/app/gestao/correcao-cega/CorrecaoCegaClient.tsx",
    "../src/app/gestao/comissoes/ComissoesSplitViewClient.tsx",
    "../src/app/gestao/recursos/GestaoRecursosSnapshotsClient.tsx",
    "../src/app/gestao/convocacao/GestaoConvocacaoAuditoriaClient.tsx",
  ];

  for (const rel of migratedSurfaces) {
    const content = fs.readFileSync(path.resolve(import.meta.dirname, rel), "utf-8");
    assert.match(
      content,
      /SuspendedNotice/,
      `Superfície ${rel} deve utilizar SuspendedNotice / InitialSuspendedNotice`
    );
    assert.doesNotMatch(
      content,
      /className="alert-error"/,
      `Superfície ${rel} não deve manter banner estático alert-error no topo`
    );
  }
});
