import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("RootLayout mantém nav principal limpa (sem links administrativos) e link único /gestao no rodapé", () => {
  const layoutPath = path.resolve(import.meta.dirname, "../src/app/layout.tsx");
  const content = fs.readFileSync(layoutPath, "utf-8");

  assert.match(content, /lang="pt-BR"/);
  assert.match(content, /href="#conteudo-principal"/);
  assert.match(content, /id="conteudo-principal"/);

  const navMatch = content.match(/<nav[\s\S]*?<\/nav>/);
  assert.ok(navMatch, "Bloco <nav> deve existir no cabeçalho");
  assert.doesNotMatch(navMatch[0], /\/banca|\/orgao|\/gestao/i);

  const footerMatch = content.match(/<footer[\s\S]*?<\/footer>/);
  assert.ok(footerMatch, "Bloco <footer> deve existir");
  assert.match(footerMatch[0], /href="\/gestao"/);
  assert.doesNotMatch(footerMatch[0], /href="\/banca"|href="\/orgao"/);
});

test("Página inicial foca nos acessos públicos/candidato sem expor atalhos administrativos", () => {
  const homePath = path.resolve(import.meta.dirname, "../src/app/page.tsx");
  const content = fs.readFileSync(homePath, "utf-8");

  assert.match(content, /S2 Projetos/);
  assert.match(content, /id="acessos-rapidos"/);
  assert.match(content, /href="\/candidato"/);
  assert.match(content, /href="\/editais"/);
  assert.doesNotMatch(content, /href="\/banca"|href="\/orgao"/);
});

test("Middleware impõe Cache-Control: private, no-store, max-age=0 em candidato e gestao", () => {
  const mwPath = path.resolve(import.meta.dirname, "../src/middleware.ts");
  const content = fs.readFileSync(mwPath, "utf-8");

  assert.match(content, /private, no-store, max-age=0/);
  assert.match(content, /\/candidato\/:path\*/);
  assert.match(content, /\/gestao\/:path\*/);
});

test("Área do Candidato usa cookie HttpOnly via BFF e nunca persiste CPF ou token em localStorage", () => {
  const loginRoute = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/api/candidato/login/route.ts"),
    "utf-8"
  );
  const cadastroRoute = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/api/candidato/cadastro/route.ts"),
    "utf-8"
  );
  const authTabs = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/CandidatoAuthTabs.tsx"),
    "utf-8"
  );
  const formInsc = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/FormularioInscricaoClient.tsx"),
    "utf-8"
  );

  assert.match(loginRoute, /httpOnly:\s*true/);
  assert.match(cadastroRoute, /httpOnly:\s*true/);
  assert.match(authTabs, /formatarMascaraCpf/);
  assert.match(authTabs, /formatarCpfOuEmailLogin/);
  assert.match(authTabs, /validarCpfDigitos/);
  assert.match(authTabs, /maxLength=\{14\}/);
  assert.doesNotMatch(authTabs, /localStorage|sessionStorage/);
  assert.doesNotMatch(formInsc, /localStorage|sessionStorage/);
});

test("Módulo de correção às cegas em /gestao/correcao-cega não serializa PII de candidato", () => {
  const blindPath = path.resolve(
    import.meta.dirname,
    "../src/app/gestao/correcao-cega/page.tsx"
  );
  const content = fs.readFileSync(blindPath, "utf-8");

  assert.match(content, /codigo_anonimo/);
  assert.doesNotMatch(content, /cpf_candidato|nome_candidato|numero_inscricao/i);
});

test("Gestão Interna Next.js usa sessão isolada HttpOnly SameSite=Strict e não depende de /admin/", () => {
  const staffLoginRoute = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/api/gestao/auth/login/route.ts"),
    "utf-8"
  );
  const gestaoPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/page.tsx"),
    "utf-8"
  );

  assert.match(staffLoginRoute, /httpOnly:\s*true/);
  assert.match(staffLoginRoute, /sameSite:\s*"strict"/);
  assert.doesNotMatch(gestaoPage, /\/admin\//);
});

test("Sidebar da Gestão Interna separa Lista de Editais e Novo Edital (PDF) com estado ativo acessível", () => {
  const layoutGestao = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/layout.tsx"),
    "utf-8"
  );
  const sidebarNav = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/GestaoSidebarNav.tsx"),
    "utf-8"
  );

  assert.match(layoutGestao, /\/gestao\/editais/);
  assert.match(layoutGestao, /\/gestao\/editais\/novo/);
  assert.match(sidebarNav, /usePathname/);
  assert.match(sidebarNav, /aria-current=/);
  assert.match(sidebarNav, /gestao-menu-link-active/);
});

test("Ações de remover/arquivar cargos e cronograma exigem modal alertdialog mostrando o item alvo e cronograma em 2 linhas", () => {
  const modalComp = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/ConfirmActionModal.tsx"),
    "utf-8"
  );
  const stageCard = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/CronogramaStageCard.tsx"),
    "utf-8"
  );
  const editClient = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/gestao/editais/[codigo]/editar/EditarEditalClient.tsx"
    ),
    "utf-8"
  );
  const newClient = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/editais/novo/NovoEditalWizardClient.tsx"),
    "utf-8"
  );

  assert.match(modalComp, /role="alertdialog"/);
  assert.match(modalComp, /aria-modal="true"/);
  assert.match(modalComp, /confirm-modal-target/);

  // Duas linhas bem distribuídas no cartão de etapa: col-4 + col-8 na linha 1 e col-6 + col-6 na linha 2
  assert.match(stageCard, /col-4/);
  assert.match(stageCard, /col-8/);
  assert.match(stageCard, /col-6/);
  assert.match(stageCard, /editable-item-header/);

  assert.match(editClient, /ConfirmActionModal/);
  assert.match(editClient, /DeletionConfirmationRequest/);
  assert.match(newClient, /ConfirmActionModal/);
  assert.match(newClient, /DeletionConfirmationRequest/);
});

test("Banner do Candidato exibe foto à esquerda, tag Sessão Autenticada Segura limpa e painel de verificação", () => {
  const candPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/page.tsx"),
    "utf-8"
  );
  const verifCard = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/candidato/VerificacaoCandidatoCard.tsx"),
    "utf-8"
  );

  assert.match(candPage, /candidate-banner-identity/);
  assert.match(candPage, /candidate-avatar-frame/);
  assert.match(candPage, /Sessão Autenticada Segura/);
  assert.doesNotMatch(candPage, /Sessão Autenticada Segura \(HttpOnly\)/);
  assert.match(candPage, /VerificacaoCandidatoCard/);
  assert.match(verifCard, /ConfirmActionModal/);
});
