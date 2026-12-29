import { cookies } from "next/headers";
import { NextResponse } from "next/server";

const CANDIDATO_COOKIE = "s2_candidato_session";

export async function PUT(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get(CANDIDATO_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sua sessão expirou. Faça login novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { detail: "Payload JSON inválido." },
      { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const upstream = await fetch(`${baseUrl}/inscricoes/me/contato-endereco`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    const text = await upstream.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { detail: "Resposta inesperada ao atualizar endereço e contato." };
    }

    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha de comunicação ao salvar seus dados de endereço e contato." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
