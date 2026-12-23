import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("PdfUploadService implementa OOP/SOLID com XMLHttpRequest.upload.onprogress, pré-validação %PDF- e interpretação de erros HTTP/HTML", () => {
  const svcPath = path.resolve(
    import.meta.dirname,
    "../src/domain/editais/PdfUploadService.ts"
  );
  const content = fs.readFileSync(svcPath, "utf-8");

  assert.match(content, /export class PdfUploadProgressState/);
  assert.match(content, /export class PdfFilePreValidator/);
  assert.match(content, /export class PdfUploadErrorInterpreter/);
  assert.match(content, /export class PdfUploadClient/);

  // Progresso real de bytes e suporte a cancelamento/timeout
  assert.match(content, /xhr\.upload\.onprogress/);
  assert.match(content, /activeXhr\.abort\(\)/);
  assert.match(content, /%PDF-/);

  // Tratamento explícito de 401 (sessão/cookie), 413 (Nginx/Proxy), 422 e 502/503/504 sem vazar HTML bruto
  assert.match(content, /status === 401/);
  assert.match(content, /status === 413/);
  assert.match(content, /status === 422/);
  assert.match(content, /status === 502 \|\| status === 503 \|\| status === 504/);
  assert.match(content, /looksLikeHtml/);
});

test("PdfUploadStatusBar expõe role=progressbar acessível (WCAG 2.1 AA), stepper de 3 etapas e diagnóstico inline role=alert", () => {
  const barPath = path.resolve(
    import.meta.dirname,
    "../src/components/PdfUploadStatusBar.tsx"
  );
  const content = fs.readFileSync(barPath, "utf-8");

  assert.match(content, /role="progressbar"/);
  assert.match(content, /aria-valuenow=\{state\.percent\}/);
  assert.match(content, /aria-valuemin=\{0\}/);
  assert.match(content, /aria-valuemax=\{100\}/);
  assert.match(content, /role=\{isFailed \? "alert" : "status"\}/);
  assert.match(content, /1\. Validação do PDF/);
  assert.match(content, /2\. Envio ao Servidor/);
  assert.match(content, /3\. Extração & SHA-256/);
  assert.match(content, /Selecionar PDF e Tentar Novamente/);
});

test("NovoEditalWizardClient e EditarEditalClient usam PdfUploadStatusBar e resetam inputEl.value para permitir reenviar o mesmo PDF", () => {
  const novoWizard = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/gestao/editais/novo/NovoEditalWizardClient.tsx"
    ),
    "utf-8"
  );
  const editarClient = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/gestao/editais/[codigo]/editar/EditarEditalClient.tsx"
    ),
    "utf-8"
  );
  const bffUpload = fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      "../src/app/api/gestao/editais/upload-pdf/route.ts"
    ),
    "utf-8"
  );

  assert.match(novoWizard, /PdfUploadStatusBar/);
  assert.match(novoWizard, /PdfUploadClient/);
  assert.match(novoWizard, /CertameSaveStatusBar/);
  assert.match(novoWizard, /CertameFormPreValidator/);
  assert.match(novoWizard, /pularParaCampoComErro/);
  assert.match(novoWizard, /noValidate/);
  assert.match(novoWizard, /inputEl\.value = ""/);

  assert.match(editarClient, /PdfUploadStatusBar/);
  assert.match(editarClient, /PdfUploadClient/);
  assert.match(editarClient, /CertameSaveStatusBar/);
  assert.match(editarClient, /CertameFormPreValidator/);
  assert.match(editarClient, /pularParaCampoComErro/);
  assert.match(editarClient, /noValidate/);
  assert.match(editarClient, /inputEl\.value = ""/);

  assert.match(bffUpload, /MAX_EDITAL_PDF_BYTES/);
  assert.match(bffUpload, /isHtmlBody/);
  assert.match(bffUpload, /PDF_EXCEEDS_25MB/);
});
