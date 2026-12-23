import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveSecureCookieFlag } from "@/lib/cookie-security";

const SESSION_COOKIE = "s2_candidato_session";

export async function POST(request: Request) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const body = await request.json();
    const upstream = await fetch(`${baseUrl}/inscricoes/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return NextResponse.json(
        { detail: data?.detail || "CPF/e-mail ou senha inválidos." },
        { status: upstream.status, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, data.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: resolveSecureCookieFlag(request),
      path: "/",
      maxAge: data.expires_in_seconds || 28800,
    });

    return NextResponse.json(
      { ok: true, candidato: data.candidato },
      { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { detail: "Serviço de autenticação temporariamente indisponível." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
