/**
 * Determina se o cookie HttpOnly deve receber o atributo `Secure`.
 * - Honra `COOKIE_SECURE=true|false` quando definido explicitamente;
 * - Caso contrário, ativa `Secure` automaticamente quando a requisição chega via HTTPS
 *   (direto ou atrás de proxy reverso `X-Forwarded-Proto: https`).
 */
export function resolveSecureCookieFlag(request: Request): boolean {
  const explicit = (process.env.COOKIE_SECURE || "").trim().toLowerCase();
  if (explicit === "true" || explicit === "1") return true;
  if (explicit === "false" || explicit === "0") return false;

  const forwardedProto = (request.headers.get("x-forwarded-proto") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === "https") return true;

  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}
