import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("Prévia SSR Público (?preview=1), Liberação Externa e Retirada por Contingência cumprem Regras 04, 05, 06 e 07", () => {
  const gestaoEditais = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/gestao/editais/GestaoEditaisClient.tsx"
    ),
    "utf-8"
  );
  const editalSlugPage = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/app/editais/[slug]/page.tsx"),
    "utf-8"
  );
  const previewBar = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/components/EditalSsrPreviewBar.tsx"),
    "utf-8"
  );
  const confirmModal = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/components/EditalVisibilityConfirmModal.tsx"
    ),
    "utf-8"
  );
  const bffVisibilidade = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/api/gestao/editais/[codigo]/visibilidade/route.ts"
    ),
    "utf-8"
  );
  const middleware = fs.readFileSync(
    path.resolve(import.meta.dirname, "../src/middleware.ts"),
    "utf-8"
  );

  // 1. SSR Público sempre disponível em /gestao/editais apontando para ?preview=1
  assert.match(gestaoEditais, /\?preview=1/);
  assert.match(gestaoEditais, /SSR Público/);
  assert.match(gestaoEditais, /✓ Liberar Edital/);
  assert.match(gestaoEditais, /Tornar indisponível/);
  assert.doesNotMatch(gestaoEditais, /Retirar do Ar/i);
  assert.match(gestaoEditais, /EditalVisibilityConfirmModal/);

  // 2. /editais/[slug] suporta prévia autenticada para staff e barra EditalSsrPreviewBar com Liberar Edital
  assert.match(editalSlugPage, /EditalSsrPreviewBar/);
  assert.match(editalSlugPage, /preview-ssr/);
  assert.match(previewBar, /✓ Liberar Edital/);
  assert.match(previewBar, /Tornar indisponível/);
  assert.doesNotMatch(previewBar, /Retirar do Ar/i);
  assert.match(previewBar, /SystemNotice\.help\(/);

  // 3. Modal de confirmação acessível (Regra 05) com detalhes do edital e motivo da contingência
  assert.match(confirmModal, /role="alertdialog"/);
  assert.match(confirmModal, /aria-modal="true"/);
  assert.match(confirmModal, /preventScroll:\s*true/);
  assert.match(confirmModal, /Confirmar e Tornar Indisponível/);
  assert.doesNotMatch(confirmModal, /Retirar do Ar/i);

  // 4. Purga instantânea de cache (0s) na BFF + proteção Cache-Control no-store no middleware para ?preview=1
  assert.match(bffVisibilidade, /revalidateTag\("public-editais"\)/);
  assert.match(bffVisibilidade, /revalidatePath\("\/editais"\)/);
  assert.match(middleware, /searchParams\.has\("preview"\)/);
});
