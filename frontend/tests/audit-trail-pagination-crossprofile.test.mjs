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

  // 1. SSR inicial consome endpoint paginado /auditoria/registros e exibe o subtítulo institucional solicitado
  assert.match(pageSrc, /auditoria\/registros\?page=1&page_size=15/);
  assert.match(pageSrc, /Módulo Administrativo 06 • Auditoria/);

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

  // 5. Exibição da Imagem Cadastrada e acesso privado/auditado ao Documento Cadastrado
  //    tanto na Modal Cruzamento Individualizado quanto na Individualização Cruzada Ativa
  const assetsCardSrc = fs.readFileSync(
    path.join(srcRoot, "components/AuditVerificationAssetsCard.tsx"),
    "utf8"
  );
  const bffFotoSrc = fs.readFileSync(
    path.join(
      srcRoot,
      "app/api/gestao/auditoria/candidatos/[candidatoId]/foto/route.ts"
    ),
    "utf8"
  );
  const bffDocSrc = fs.readFileSync(
    path.join(
      srcRoot,
      "app/api/gestao/auditoria/candidatos/[candidatoId]/documento/route.ts"
    ),
    "utf8"
  );

  assert.match(modalSrc, /AuditVerificationAssetsCard/);
  assert.match(sectionSrc, /AuditVerificationAssetsCard/);
  assert.match(assetsCardSrc, /Acessar Documento Cadastrado/);
  assert.match(assetsCardSrc, /Ampliar Imagem Cadastrada/);
  assert.match(assetsCardSrc, /\/api\/gestao\/auditoria\/candidatos\//);
  assert.match(bffFotoSrc, /private, no-store, max-age=0/);
  assert.match(bffDocSrc, /private, no-store, max-age=0/);

  // 6. Linguagem clara e usual: nenhuma tela de convocação/auditoria exibe o jargão técnico "GENESIS"
  const clientConvSrc = fs.readFileSync(
    path.join(srcRoot, "app/gestao/convocacao/GestaoConvocacaoAuditoriaClient.tsx"),
    "utf8"
  );
  assert.doesNotMatch(clientConvSrc, /GENESIS/i);
  assert.doesNotMatch(sectionSrc, /GENESIS/i);
  assert.doesNotMatch(modalSrc, /GENESIS/i);
  assert.match(typesSrc, /do primeiro ao último registro da auditoria/);
  assert.match(typesSrc, /Primeiro registro da trilha \(sem registro anterior\)/);
});
