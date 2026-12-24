import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const CANDIDATO_COOKIE = "s2_candidato_session";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ inscricaoId: string; docId: string }> }
) {
  const cookieStore = await cookies();
  const token = cookieStore.get(CANDIDATO_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sua sessão de candidato expirou. Entre novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const { inscricaoId, docId } = await context.params;
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/inscricoes/me/${encodeURIComponent(inscricaoId)}/documentos/${encodeURIComponent(
        docId
      )}/abrir`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );

    if (!upstream.ok) {
      const errText = await upstream.text();
      return new NextResponse(errText || "Arquivo indisponível.", {
        status: upstream.status,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      });
    }

    const bytes = await upstream.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/pdf",
        "Content-Disposition":
          upstream.headers.get("content-disposition") || 'inline; filename="comprovante"',
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao abrir documento no cofre privado." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
