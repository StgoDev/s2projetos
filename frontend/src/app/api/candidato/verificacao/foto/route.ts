import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const CANDIDATO_COOKIE = "s2_candidato_session";

export async function GET() {
  const cookieStore = await cookies();
  const token = cookieStore.get(CANDIDATO_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão expirada." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const upstream = await fetch(`${baseUrl}/inscricoes/me/verificacao/foto`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { detail: "Foto não encontrada." },
        { status: upstream.status, headers: { "Cache-Control": "private, no-store, max-age=0" } }
      );
    }

    const buf = await upstream.arrayBuffer();
    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao carregar foto." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const token = cookieStore.get(CANDIDATO_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sua sessão expirou. Faça login novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return NextResponse.json(
      { detail: "Envie um formulário multipart válido." },
      { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const arquivo = incomingForm.get("arquivo");
  if (!(arquivo instanceof Blob)) {
    return NextResponse.json(
      { detail: "Selecione uma imagem PNG ou JPEG." },
      { status: 422, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const upstreamForm = new FormData();
  const filename =
    "name" in arquivo && typeof arquivo.name === "string" ? arquivo.name : "foto.jpg";
  upstreamForm.append("arquivo", arquivo, filename);

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const upstream = await fetch(`${baseUrl}/inscricoes/me/verificacao/foto`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: upstreamForm,
      cache: "no-store",
    });
    const text = await upstream.text();
    const parsed = text ? JSON.parse(text) : {};
    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Erro de comunicação ao salvar foto." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  const token = cookieStore.get(CANDIDATO_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sua sessão expirou." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const upstream = await fetch(`${baseUrl}/inscricoes/me/verificacao/foto`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const text = await upstream.text();
    const parsed = text ? JSON.parse(text) : {};
    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Erro ao remover foto." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
