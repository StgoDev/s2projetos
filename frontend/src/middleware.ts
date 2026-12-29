import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const response = NextResponse.next();
  const pathname = request.nextUrl.pathname;

  const isStaffPreviewEdital =
    pathname.startsWith("/editais/") && request.nextUrl.searchParams.has("preview");
  const isStaffPreviewMarketing =
    (pathname === "/" && request.nextUrl.searchParams.has("preview_marketing")) ||
    (pathname.startsWith("/noticias/") && request.nextUrl.searchParams.has("preview"));

  if (
    isStaffPreviewEdital ||
    isStaffPreviewMarketing ||
    pathname.startsWith("/candidato") ||
    pathname.startsWith("/gestao") ||
    pathname.startsWith("/api/candidato") ||
    pathname.startsWith("/api/gestao") ||
    pathname.startsWith("/banca") ||
    pathname.startsWith("/orgao") ||
    pathname.startsWith("/auditoria")
  ) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    response.headers.set("Pragma", "no-cache");
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/noticias/:path*",
    "/candidato/:path*",
    "/editais/:path*",
    "/gestao/:path*",
    "/api/candidato/:path*",
    "/api/gestao/:path*",
    "/banca/:path*",
    "/orgao/:path*",
    "/auditoria/:path*",
  ],
};
