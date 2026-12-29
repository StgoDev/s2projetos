import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

const MAX_SOCIAL_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

function jsonNoStore(payload: Record<string, unknown>, status: number) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return jsonNoStore(
      { detail: "Sessão administrativa expirada. Autentique-se novamente." },
      401
    );
  }

  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return jsonNoStore(
      { detail: "Não foi possível processar o arquivo de imagem enviado." },
      400
    );
  }

  const arquivo = incomingForm.get("arquivo");
  if (!(arquivo instanceof Blob) || arquivo.size === 0) {
    return jsonNoStore(
      { detail: "Selecione uma imagem válida (PNG, JPG ou WebP) para envio." },
      422
    );
  }

  if (arquivo.size > MAX_SOCIAL_IMAGE_BYTES) {
    return jsonNoStore(
      { detail: "A imagem excede o tamanho máximo permitido de 5 MB." },
      413
    );
  }

  const upstreamForm = new FormData();
  const filename =
    "name" in arquivo && typeof arquivo.name === "string"
      ? arquivo.name
      : "compartilhamento.png";
  upstreamForm.append("arquivo", arquivo, filename);

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const upstream = await fetch(`${baseUrl}/gestao/marketing/upload-imagem-social`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: upstreamForm,
      cache: "no-store",
    });

    const text = await upstream.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = { detail: "Erro ao processar resposta do upload de imagem." };
    }

    if (upstream.ok) {
      revalidateTag("public-marketing");
      revalidatePath("/noticias");
    }

    return jsonNoStore(parsed, upstream.status);
  } catch {
    return jsonNoStore(
      { detail: "Falha de comunicação com o servidor ao enviar a imagem." },
      503
    );
  }
}
