import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
};

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ codigo: string }> }
) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão administrativa expirada. Autentique-se novamente." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { codigo } = await context.params;
  const bodyText = await request.text();
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/gestao/editais/certames/${encodeURIComponent(codigo)}/visibilidade-externa`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: bodyText,
        cache: "no-store",
      }
    );

    const respText = await upstream.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = respText ? (JSON.parse(respText) as Record<string, unknown>) : {};
    } catch {
      parsed = { detail: respText || "Erro inesperado ao alterar visibilidade externa." };
    }

    if (upstream.ok) {
      revalidateTag("public-editais");
      revalidateTag("public-marketing");
      revalidatePath("/");
      revalidatePath("/noticias");
      revalidatePath("/noticias/[slug]", "page");
      revalidatePath("/editais");
      revalidatePath("/editais/[slug]", "page");
      if (typeof parsed.slug === "string" && parsed.slug) {
        revalidatePath(`/editais/${parsed.slug}`);
      }
      revalidatePath("/candidato");
      revalidatePath("/gestao/editais");
    }

    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: NO_STORE_HEADERS,
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha de comunicação com o servidor ao atualizar visibilidade do edital." },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}
