import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ candidatoId: string }> }
) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão administrativa expirada. Autentique-se novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const { candidatoId } = await context.params;
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/gestao/auditoria/candidatos/${encodeURIComponent(
        candidatoId
      )}/verificacao/documento`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );

    if (!upstream.ok) {
      const errText = await upstream.text();
      return new NextResponse(errText || "Documento oficial indisponível.", {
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
          upstream.headers.get("content-disposition") ||
          'inline; filename="documento-verificacao"',
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao abrir documento oficial no armazenamento privado." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
