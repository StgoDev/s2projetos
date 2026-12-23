import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão administrativa expirada. Autentique-se novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return NextResponse.json(
      { detail: "Envie um formulário multipart/form-data contendo o arquivo PDF." },
      { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const arquivo = incomingForm.get("arquivo");
  if (!(arquivo instanceof Blob)) {
    return NextResponse.json(
      { detail: "Selecione um arquivo PDF válido para análise." },
      { status: 422, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const upstreamForm = new FormData();
  const filename = "name" in arquivo && typeof arquivo.name === "string" ? arquivo.name : "edital.pdf";
  upstreamForm.append("arquivo", arquivo, filename);

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const upstream = await fetch(`${baseUrl}/gestao/editais/analisar-pdf`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: upstreamForm,
      cache: "no-store",
    });
    const text = await upstream.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { detail: text || "Erro ao analisar PDF." };
    }
    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha de comunicação com o motor Python de extração de PDF." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
