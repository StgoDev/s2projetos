import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ sha256: string }> }
) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão administrativa necessária para prévia de mídia." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const { sha256 } = await context.params;
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/gestao/marketing/midia/${encodeURIComponent(sha256)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );

    if (!upstream.ok) {
      return NextResponse.json(
        { detail: "Imagem de prévia não encontrada." },
        { status: upstream.status }
      );
    }

    const buffer = await upstream.arrayBuffer();
    const contentType = upstream.headers.get("content-type") || "image/png";

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao carregar prévia da imagem." },
      { status: 503 }
    );
  }
}
