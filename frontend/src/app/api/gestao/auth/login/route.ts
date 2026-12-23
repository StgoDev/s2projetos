import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveSecureCookieFlag } from "@/lib/cookie-security";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function POST(request: Request) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const body = await request.json();
    const upstream = await fetch(`${baseUrl}/gestao/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return NextResponse.json(
        { detail: data?.detail || "Credenciais administrativas inválidas." },
        { status: upstream.status, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(STAFF_SESSION_COOKIE, data.token, {
      httpOnly: true,
      sameSite: "strict",
      secure: resolveSecureCookieFlag(request),
      path: "/",
      maxAge: data.expires_in_seconds || 28800,
    });

    return NextResponse.json(
      { ok: true, operador: data.operador },
      { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { detail: "Serviço administrativo indisponível no momento." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
