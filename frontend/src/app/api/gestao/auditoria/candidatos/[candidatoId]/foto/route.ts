import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function GET(
  request: NextRequest,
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
  const registrarAuditoria =
    request.nextUrl.searchParams.get("registrar_auditoria") === "1"
      ? "?registrar_auditoria=true"
      : "";
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/gestao/auditoria/candidatos/${encodeURIComponent(
        candidatoId
      )}/verificacao/foto${registrarAuditoria}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );

    if (!upstream.ok) {
      const errText = await upstream.text();
      return new NextResponse(errText || "Foto de identificação indisponível.", {
        status: upstream.status,
        headers: { "Cache-Control": "private, no-store, max-age=0" },
      });
    }

    const bytes = await upstream.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
        "Content-Disposition":
          upstream.headers.get("content-disposition") ||
          'inline; filename="foto-verificacao.jpg"',
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao carregar foto de verificação no cofre privado." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
