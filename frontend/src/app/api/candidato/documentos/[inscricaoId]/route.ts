import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const CANDIDATO_COOKIE = "s2_candidato_session";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ inscricaoId: string }> }
) {
  const cookieStore = await cookies();
  const token = cookieStore.get(CANDIDATO_COOKIE)?.value;
  if (!token) {
    return NextResponse.json(
      { detail: "Sua sessão de candidato expirou. Entre novamente." },
      { status: 401, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return NextResponse.json(
      { detail: "Formato de upload inválido." },
      { status: 400, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const arquivo = incomingForm.get("arquivo");
  const categoria = String(incomingForm.get("categoria") || "COMPROVANTE_PAGAMENTO");
  if (!(arquivo instanceof Blob)) {
    return NextResponse.json(
      { detail: "Selecione um arquivo válido (PDF, PNG ou JPEG) para envio privado." },
      { status: 422, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }

  const upstreamForm = new FormData();
  const filename =
    "name" in arquivo && typeof arquivo.name === "string" ? arquivo.name : "comprovante.bin";
  upstreamForm.append("categoria", categoria);
  upstreamForm.append("arquivo", arquivo, filename);

  const { inscricaoId } = await context.params;
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/inscricoes/me/${encodeURIComponent(inscricaoId)}/documentos`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: upstreamForm,
        cache: "no-store",
      }
    );
    const text = await upstream.text();
    let parsed: unknown = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { detail: text || "Falha ao enviar documento." };
    }
    return NextResponse.json(parsed, {
      status: upstream.status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Erro de comunicação ao gravar documento no cofre privado LGPD." },
      { status: 503, headers: { "Cache-Control": "private, no-store, max-age=0" } }
    );
  }
}
