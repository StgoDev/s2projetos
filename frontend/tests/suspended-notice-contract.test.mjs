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
  assert.match(domain, /export class SystemNoticeBus/);
  assert.match(domain, /public static help\(/);
  assert.match(domain, /Entendi, fechar aviso/);
  assert.match(domain, /Entendi, fechar ajuda/);

  // Deve ser renderizado via Portal em document.body e preservar posição de rolagem (window.scrollY)
  assert.match(component, /createPortal\(/);
  assert.match(component, /role="alertdialog"/);
  assert.match(component, /event\.key === "Escape"/);
  assert.match(component, /preventScroll:\s*true/);
  assert.match(component, /window\.scrollY/);
  assert.match(component, /suspended-notice-header-help/);
  assert.match(component, /export function InitialSuspendedNotice/);
  assert.match(component, /export function GlobalSuspendedNoticeHost/);

  const rootLayout = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/layout.tsx"),
    "utf-8"
  );
  assert.match(rootLayout, /GlobalSuspendedNoticeHost/);

  // PROIBIÇÃO ABSOLUTA de auto-fechamento por temporizador (setTimeout / setInterval)
  assert.doesNotMatch(
    component,
    /\b(setTimeout|setInterval)\s*\(/,
    "SuspendedNotice NUNCA deve fechar automaticamente por temporizador"
  );

  // Estilos viewport-fixed, borda padrão `border: 1px solid var(--border);` do sistema e cabeçalhos #7f1d1d / var(--primary)
  assert.match(css, /\.suspended-notice-viewport\s*\{[\s\S]*?position:\s*fixed/);
  assert.match(css, /\.suspended-notice-card\s*\{[\s\S]*?border:\s*1px solid var\(--border\);/);
  assert.doesNotMatch(css, /\.suspended-notice-card-error\s*\{[\s\S]*?border/);
  assert.match(css, /\.suspended-notice-header-error\s*\{[\s\S]*?background:\s*#7f1d1d/);
  assert.match(css, /\.suspended-notice-header-help\s*\{[\s\S]*?background:\s*var\(--primary\)/);
  assert.match(css, /\.btn-help-inline/);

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

  const rule07Path = path.resolve(
    import.meta.dirname,
    "../../.agents/rules/07-suspended-notifications-standard.md"
  );
  if (fs.existsSync(rule07Path)) {
    const rule07Content = fs.readFileSync(rule07Path, "utf-8");
    assert.match(rule07Content, /trigger:\s*always_on/);
    assert.match(rule07Content, /GlobalSuspendedNoticeHost/);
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
    "../src/components/EditalSsrPreviewBar.tsx",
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

test("Fluxo guiado ?inscrever= e botões ? Ajuda utilizam SystemNotice.help sem banner estático 'Quase lá!' no topo", () => {
  const candidatoPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/page.tsx"),
    "utf-8"
  );
  const authTabs = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/CandidatoAuthTabs.tsx"),
    "utf-8"
  );
  const btnVisitante = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/candidato/SelecionarEditalVisitanteButton.tsx"
    ),
    "utf-8"
  );
  const guideBus = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/domain/ui/CandidateEnrollmentGuideBus.ts"),
    "utf-8"
  );

  assert.doesNotMatch(candidatoPage, /<strong>Quase lá!<\/strong>/);
  assert.doesNotMatch(candidatoPage, /href=\{`\/candidato\?inscrever=/);
  assert.match(candidatoPage, /SelecionarEditalVisitanteButton/);
  assert.match(btnVisitante, /CandidateEnrollmentGuideBus\.requestGuidedEnrollment/);
  assert.match(guideBus, /export class CandidateEnrollmentGuideBus/);
  assert.match(authTabs, /CandidateEnrollmentGuideBus\.subscribe/);
  assert.match(authTabs, /SystemNotice\.help\(/);

  const helpSurfaces = [
    "../src/app/candidato/CandidatoAuthTabs.tsx",
    "../src/app/candidato/VerificacaoCandidatoCard.tsx",
    "../src/app/candidato/DocumentoUploadBox.tsx",
    "../src/app/gestao/editais/novo/NovoEditalWizardClient.tsx",
    "../src/app/gestao/editais/[codigo]/editar/EditarEditalClient.tsx",
    "../src/app/gestao/inscricoes/GestaoInscricoesClient.tsx",
  ];

  for (const rel of helpSurfaces) {
    const content = fs.readFileSync(path.resolve(import.meta.dirname, rel), "utf-8");
    assert.match(content, /SystemNotice\.help\(/, `Superfície ${rel} deve usar SystemNotice.help`);
    assert.match(content, /btn-help-inline/, `Superfície ${rel} deve expor botão btn-help-inline`);
  }
});

function collectAllFrontendFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectAllFrontendFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

test("Regra 07: Padrão global estrito — zero banners estáticos (alert-error/alert-success) ou window.alert em frontend/src/app", () => {
  const appDir = path.resolve(import.meta.dirname, "../src/app");
  const files = collectAllFrontendFiles(appDir);

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, "utf-8");
    assert.doesNotMatch(
      content,
      /className=["'][^"']*\b(alert-error|alert-success)\b[^"']*["']/,
      `Banner estático proibido pela Regra 07 encontrado em ${filePath}`
    );
    assert.doesNotMatch(
      content,
      /\bwindow\.(alert|confirm)\s*\(/,
      `Alerta nativo bloqueante proibido pela Regra 07 encontrado em ${filePath}`
    );
  }
});

test("Regra 07 §3: Limpeza automática de query params transitórios/inválidos e exclusividade ActiveNoticeArbitrator", () => {
  const domain = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/domain/ui/SystemNotice.ts"),
    "utf-8"
  );
  const component = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/SuspendedNotice.tsx"),
    "utf-8"
  );
  const consultaCard = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/ConsultaProtocoloCard.tsx"),
    "utf-8"
  );
  const selecionarBtn = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/candidato/SelecionarEditalVisitanteButton.tsx"
    ),
    "utf-8"
  );
  const candidatoPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/page.tsx"),
    "utf-8"
  );
  const gestaoPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/page.tsx"),
    "utf-8"
  );
  const gestaoEditais = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/gestao/editais/GestaoEditaisClient.tsx"
    ),
    "utf-8"
  );

  assert.match(domain, /export class TransientUrlParamsCleaner/);
  assert.match(domain, /export class ActiveNoticeArbitrator/);
  assert.match(component, /ActiveNoticeArbitrator\.claim\(/);
  assert.match(component, /ActiveNoticeArbitrator\.release\(/);
  assert.match(component, /clearUrlParamsOnDismiss/);

  // ConsultaProtocoloCard usa ClearableInput + botão Limpar Campo, removendo `protocolo` do input/memória/URL
  const clearableInput = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/ClearableInput.tsx"),
    "utf-8"
  );
  assert.match(clearableInput, /clearable-input-btn/);
  assert.match(clearableInput, /preventScroll:\s*true/);
  assert.match(consultaCard, /ClearableInput/);
  assert.match(consultaCard, /Limpar Campo/);
  assert.match(consultaCard, /limparConsultaCompleta/);
  assert.match(consultaCard, /TransientUrlParamsCleaner\.removeParams\(\["protocolo"\]\)/);
  assert.match(consultaCard, /CandidateEnrollmentGuideBus\.subscribe/);
  assert.match(consultaCard, /hasEnrollmentIntent/);

  // SelecionarEditalVisitanteButton limpa `protocolo` e `novo_protocolo` ao ativar `inscrever`
  assert.match(selecionarBtn, /remove:\s*\["protocolo",\s*"novo_protocolo"\]/);

  // Consume-On-Dismiss nos parâmetros transitórios globais
  assert.match(candidatoPage, /clearUrlParamsOnDismiss=\{\["novo_protocolo"\]\}/);
  assert.match(gestaoPage, /clearUrlParamsOnDismiss=\{\["acesso_restrito"\]\}/);
  assert.match(gestaoEditais, /TransientUrlParamsCleaner\.removeParams\(\["criado",\s*"editado"\]\)/);
});
