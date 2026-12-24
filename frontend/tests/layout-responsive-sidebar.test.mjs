import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("Layout global define larguras fluidas (1440px público / 1740px gestão), proteção contra overflow-x e tabelas stacked em mobile", () => {
  const css = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/globals.css"),
    "utf-8"
  );

  assert.match(css, /--layout-public-max:\s*1440px/);
  assert.match(css, /--layout-gestao-max:\s*1740px/);
  assert.match(css, /overflow-x:\s*clip/);
  assert.match(css, /\.table-responsive/);
  assert.match(css, /\.data-table-stacked/);
  assert.match(css, /attr\(data-label\)/);
  assert.match(css, /\.gestao-shell-collapsed/);
});

test("Sidebar da Gestão Interna possui botão acessível de recolher/expandir (aria-expanded) no desktop e mobile sem usar localStorage", () => {
  const shell = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/GestaoWorkspaceShell.tsx"),
    "utf-8"
  );
  const nav = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/gestao/GestaoSidebarNav.tsx"),
    "utf-8"
  );

  assert.match(shell, /gestao-collapse-btn/);
  assert.match(shell, /gestao-mobile-toggle-btn/);
  assert.match(shell, /aria-expanded=/);
  assert.doesNotMatch(shell, /localStorage|sessionStorage/);
  assert.match(nav, /renderModuleIcon/);
});

test("Página pública do edital (/editais/[slug]) envolve Quadro de Cargos e Cronograma em ResponsiveTable com data-label mobile", () => {
  const editalPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/editais/[slug]/page.tsx"),
    "utf-8"
  );

  assert.match(editalPage, /ResponsiveTable/);
  assert.match(editalPage, /data-table-stacked/);
  assert.match(editalPage, /data-label="Escolaridade Mínima"/);
  assert.match(editalPage, /data-label="Atividade \/ Etapa"/);
});
