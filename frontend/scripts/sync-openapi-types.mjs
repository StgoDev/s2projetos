/**
 * Sincroniza as rotas do contrato OpenAPI 3.1 gerado pelo Django Ninja (/api/v1/openapi.json)
 * para um manifesto tipado em TypeScript (`src/types/openapi-routes.gen.ts`).
 */
import fs from "node:fs";
import path from "node:path";

const baseUrl = (process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1").replace(
  /\/+$/,
  ""
);

const res = await fetch(`${baseUrl}/openapi.json`);
if (!res.ok) {
  throw new Error(`Falha ao consultar ${baseUrl}/openapi.json: HTTP ${res.status}`);
}

const spec = await res.json();
const paths = Object.keys(spec.paths || {}).sort();

const outDir = path.resolve(import.meta.dirname, "../src/types");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "openapi-routes.gen.ts");

const lines = [
  "// Arquivo gerado automaticamente a partir do OpenAPI 3.1 do Django Ninja.",
  `// Título: ${spec.info?.title || "s2projetos API"} v${spec.info?.version || "1.0.0"}`,
  "export const OPENAPI_PATHS = [",
  ...paths.map((p) => `  ${JSON.stringify(p)},`),
  "] as const;",
  "",
  "export type OpenApiPath = (typeof OPENAPI_PATHS)[number];",
  "",
];

fs.writeFileSync(outFile, lines.join("\n"), "utf-8");
console.log(`[sync-api-types] ${paths.length} rotas sincronizadas em src/types/openapi-routes.gen.ts`);
