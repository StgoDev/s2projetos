import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "../src");

test("Gestão de Inscrições e Triagem de Isenções suportam alta demanda com Nº Ordem, Data/Hora BRT, paginação, exclusão confirmada e lote", () => {
  const inscSection = fs.readFileSync(
    path.join(srcRoot, "app/gestao/inscricoes/InscricoesPaginatedSection.tsx"),
    "utf8"
  );
  const isoSection = fs.readFileSync(
    path.join(srcRoot, "app/gestao/inscricoes/IsencoesTriageSection.tsx"),
    "utf8"
  );
  const deleteModal = fs.readFileSync(
    path.join(srcRoot, "components/InscricaoDeleteConfirmModal.tsx"),
    "utf8"
  );
  const decisionModal = fs.readFileSync(
    path.join(srcRoot, "components/IsencaoDecisionModal.tsx"),
    "utf8"
  );

  // 1. Inscrições: Nº Ordem, Data e Hora (BRT), paginação assíncrona e ClearableInput
  assert.match(inscSection, /Nº Ordem/);
  assert.match(inscSection, /Data e Hora \(BRT\)/);
  assert.match(inscSection, /i\.numero_ordem/);
  assert.match(inscSection, /i\.data_brt/);
  assert.match(inscSection, /i\.hora_brt/);
  assert.match(inscSection, /\/api\/gestao\/proxy\/inscricoes\/registros\?/);
  assert.match(inscSection, /ClearableInput/);
  assert.match(inscSection, /« Primeira/);
  assert.match(inscSection, /Última »/);
  assert.doesNotMatch(inscSection, /<form[^>]*\b(action|method)=/i);

  // 2. Exclusão de inscrição exige modal alertdialog mostrando dados exatos e preservando cadastro do candidato
  assert.match(inscSection, /InscricaoDeleteConfirmModal/);
  assert.match(deleteModal, /role="alertdialog"/);
  assert.match(deleteModal, /aria-modal="true"/);
  assert.match(deleteModal, /Confirmar Exclusão Administrativa desta Inscrição\?/);
  assert.match(deleteModal, /O cadastro de usuário do candidato permanecerá intacto/);

  // 3. Triagem de Isenções: abas por status, Nº Ordem, Data/Hora, comprovante privado e decisão em lote
  assert.match(isoSection, /\/api\/gestao\/proxy\/inscricoes\/isencoes\?/);
  assert.match(isoSection, /\/api\/gestao\/proxy\/inscricoes\/isencoes\/decidir-lote/);
  assert.match(isoSection, /Deferir Selecionadas/);
  assert.match(isoSection, /Indeferir Selecionadas/);
  assert.match(isoSection, /Ver Comprovante/);
  assert.match(isoSection, /ClearableInput/);
  assert.doesNotMatch(isoSection, /<form[^>]*\b(action|method)=/i);
  assert.match(decisionModal, /role="alertdialog"/);
  assert.match(decisionModal, /aria-modal="true"/);
});
