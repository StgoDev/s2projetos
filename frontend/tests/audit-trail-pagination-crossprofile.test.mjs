import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "../src");

test("Trilha de Auditoria em /gestao/convocacao exibe Data e Hora BRT, paginação assíncrona e cruzamento de perfil", () => {
  const pageSrc = fs.readFileSync(
    path.join(srcRoot, "app/gestao/convocacao/page.tsx"),
    "utf8"
  );
  const sectionSrc = fs.readFileSync(
    path.join(srcRoot, "app/gestao/convocacao/AuditTrailSection.tsx"),
    "utf8"
  );
  const modalSrc = fs.readFileSync(
    path.join(srcRoot, "components/AuditCrossProfileModal.tsx"),
    "utf8"
  );
  const typesSrc = fs.readFileSync(
    path.join(srcRoot, "domain/auditoria/AuditTrailTypes.ts"),
    "utf8"
  );

  // 1. SSR inicial consome endpoint paginado /auditoria/registros
  assert.match(pageSrc, /auditoria\/registros\?page=1&page_size=15/);

  // 2. Exibição obrigatória de Data e Hora (America/Sao_Paulo / BRT) na tabela e na modal
  assert.match(sectionSrc, /Bloco \/ Data e Hora \(BRT\)/);
  assert.match(sectionSrc, /ev\.data_brt/);
  assert.match(sectionSrc, /ev\.hora_brt/);
  assert.match(modalSrc, /Data e Hora Oficial \(America\/Sao_Paulo\)/);

  // Botão inferior da modal usa apenas "Fechar" e zero referência ao termo "Dossiê" na UI
  assert.match(modalSrc, />\s*Fechar\s*<\/button>/);
  assert.doesNotMatch(modalSrc, /Dossi[êe]/i);

  // 3. Paginação completa assíncrona com AsyncActionButton e ClearableInput (Regras 06 e 07)
  assert.match(sectionSrc, /\/api\/gestao\/proxy\/auditoria\/registros\?/);
  assert.match(sectionSrc, /ClearableInput/);
  assert.match(sectionSrc, /« Primeira/);
  assert.match(sectionSrc, /‹ Anterior/);
  assert.match(sectionSrc, /Próxima ›/);
  assert.match(sectionSrc, /Última »/);
  assert.match(sectionSrc, /SystemNotice\.help/);
  assert.match(sectionSrc, />\s*Ajuda\?\s*<\/button>/);
  assert.doesNotMatch(sectionSrc, /<form[^>]*\b(action|method)=/i);

  // 4. Individualização cruzada entre Perfil Cadastrado no Sistema e Registro Salvo
  assert.match(sectionSrc, /Perfil Cadastrado × Ator no Log/);
  assert.match(sectionSrc, /Cruzar Perfil &amp; Registro/);
  assert.match(sectionSrc, /Isolar Usuário/);
  assert.match(modalSrc, /role="dialog"/);
  assert.match(modalSrc, /aria-modal="true"/);
  assert.match(modalSrc, /1\. Perfil Cadastrado no Sistema/);
  assert.match(modalSrc, /2\. Registro Salvo \(AuditLogEntry #/);
  assert.match(typesSrc, /AuditPaginationRangeCalculator/);
});
