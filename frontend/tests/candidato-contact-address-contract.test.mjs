import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "../src");

test("Endereço Residencial e Contato são obrigatórios com máscara em novos cadastros e exigidos de candidatos logados", () => {
  const policySrc = fs.readFileSync(
    path.join(srcRoot, "domain/candidato/CandidateContactAddressPolicy.ts"),
    "utf8"
  );
  const fieldsSrc = fs.readFileSync(
    path.join(srcRoot, "app/candidato/CandidateContactAddressFields.tsx"),
    "utf8"
  );
  const authTabsSrc = fs.readFileSync(
    path.join(srcRoot, "app/candidato/CandidatoAuthTabs.tsx"),
    "utf8"
  );
  const cardLogadoSrc = fs.readFileSync(
    path.join(srcRoot, "app/candidato/DadosCadastraisContatoEnderecoCard.tsx"),
    "utf8"
  );
  const candPageSrc = fs.readFileSync(
    path.join(srcRoot, "app/candidato/page.tsx"),
    "utf8"
  );
  const inscreverPageSrc = fs.readFileSync(
    path.join(srcRoot, "app/candidato/inscrever/[slug]/page.tsx"),
    "utf8"
  );
  const bffUpdateSrc = fs.readFileSync(
    path.join(srcRoot, "app/api/candidato/perfil/contato-endereco/route.ts"),
    "utf8"
  );

  // 1. Classes OOP dedicadas de máscara e validação (SOLID Regra 05)
  assert.match(policySrc, /export class BrazilianPhoneMasker/);
  assert.match(policySrc, /export class PostalCodeMasker/);
  assert.match(policySrc, /export class CandidateContactAddressValidator/);
  assert.match(policySrc, /BRAZIL_UF_OPTIONS/);

  // 2. Campos com máscaras em tempo real e obrigatoriedade no formulário compartilhado
  assert.match(fieldsSrc, /BrazilianPhoneMasker\.formatMobile/);
  assert.match(fieldsSrc, /BrazilianPhoneMasker\.formatHybrid/);
  assert.match(fieldsSrc, /PostalCodeMasker\.format/);
  assert.match(fieldsSrc, /Celular \/ WhatsApp Principal \(com DDD\) \*/);
  assert.match(fieldsSrc, /CEP Residencial \*/);
  assert.match(fieldsSrc, /Logradouro \(Rua, Avenida, Travessa ou Povoado\) \*/);
  assert.match(fieldsSrc, /Bairro \/ Distrito \/ Localidade \*/);
  assert.match(fieldsSrc, /Cidade \/ Município \*/);
  assert.match(fieldsSrc, /UF \(Estado\) \*/);

  // 3. Novo cadastro exige e envia todos os campos validados
  assert.match(authTabsSrc, /CandidateContactAddressFields/);
  assert.match(authTabsSrc, /CandidateContactAddressValidator\.validate/);
  assert.match(authTabsSrc, /Contato e Endereço Residencial \(Obrigatórios\)/);

  // 4. Candidato logado possui cartão de validação obrigatória + trava server-side pré-inscrição
  assert.match(candPageSrc, /DadosCadastraisContatoEnderecoCard/);
  assert.match(cardLogadoSrc, /Atualização Cadastral Obrigatória: Endereço e Contato/);
  assert.match(cardLogadoSrc, /SuspendedNotice/);
  assert.match(cardLogadoSrc, /useAsyncAction/);
  assert.match(inscreverPageSrc, /!me\.candidato\.cadastro_contato_endereco_completo/);
  assert.match(inscreverPageSrc, /completar_cadastro=1&destino_inscricao=/);

  // 5. BFF autenticada via cookie HttpOnly sem cache público (LGPD)
  assert.match(bffUpdateSrc, /s2_candidato_session/);
  assert.match(bffUpdateSrc, /private, no-store, max-age=0/);
});
