import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

async function forwardToStaffApi(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sessão administrativa expirada. Autentique-se novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const { path } = await context.params;
  const subPath = path.join("/");
  const search = request.nextUrl.search || "";
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  const contentType = request.headers.get("content-type");
  if (contentType) {
    headers["Content-Type"] = contentType;
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const bodyText = hasBody ? await request.text() : undefined;

  try {
    const upstream = await fetch(`${baseUrl}/gestao/${subPath}${search}`, {
      method: request.method,
      headers,
      body: bodyText,
      cache: "no-store",
    });

    const respText = await upstream.text();
    let parsed: unknown = {};
    try {
      parsed = respText ? JSON.parse(respText) : {};
    } catch {
      parsed = { detail: respText || "Erro inesperado na API." };
    }

    if (
      upstream.ok &&
      hasBody &&
      (subPath.startsWith("editais") || subPath.startsWith("marketing"))
    ) {
      revalidateTag("public-editais");
      revalidateTag("public-marketing");
      revalidatePath("/");
      revalidatePath("/noticias");
      revalidatePath("/noticias/[slug]", "page");
      revalidatePath("/editais");
      revalidatePath("/editais/[slug]", "page");
      revalidatePath("/candidato");
    }

    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha de comunicação com o motor Python de gestão." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return forwardToStaffApi(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return forwardToStaffApi(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return forwardToStaffApi(request, context);
}
