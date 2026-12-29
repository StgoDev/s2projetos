import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const bodyText = await request.text();
    const upstream = await fetch(`${baseUrl}/marketing/proposta-orgao`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyText,
      cache: "no-store",
    });
    const text = await upstream.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { detail: "Falha ao registrar solicitação institucional." };
    }
    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Serviço temporariamente indisponível. Tente novamente em instantes." },
      { status: 503 }
    );
  }
}
