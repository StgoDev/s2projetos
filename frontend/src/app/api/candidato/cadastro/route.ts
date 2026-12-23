import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveSecureCookieFlag } from "@/lib/cookie-security";

const SESSION_COOKIE = "s2_candidato_session";

export async function POST(request: Request) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const body = await request.json();
    const upstream = await fetch(`${baseUrl}/inscricoes/auth/cadastro`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return NextResponse.json(
        { detail: data?.detail || "Não foi possível concluir o cadastro." },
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
      { status: 201, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { detail: "Serviço de cadastro temporariamente indisponível." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
