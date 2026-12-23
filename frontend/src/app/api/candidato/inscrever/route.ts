import { cookies } from "next/headers";
import { NextResponse } from "next/server";

const SESSION_COOKIE = "s2_candidato_session";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão expirada. Faça login novamente para concluir sua inscrição." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const body = await request.json();
    const upstream = await fetch(`${baseUrl}/inscricoes/me/inscrever`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return NextResponse.json(
        { detail: data?.detail || "Não foi possível registrar a inscrição." },
        { status: upstream.status, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    return NextResponse.json(data, {
      status: 201,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Erro de comunicação ao registrar inscrição." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
