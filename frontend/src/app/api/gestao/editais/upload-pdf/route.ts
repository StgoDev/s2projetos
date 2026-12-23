import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

const MAX_EDITAL_PDF_BYTES = 25 * 1024 * 1024; // 25 MB

function jsonNoStore(payload: Record<string, unknown>, status: number) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}

function isHtmlBody(raw: string): boolean {
  return /^\s*<!doctype\s+html|^\s*<html/i.test(raw || "");
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_SESSION_COOKIE)?.value;
  if (!token) {
    return jsonNoStore(
      {
        code: "SESSION_EXPIRED",
        detail: "Sessão administrativa ausente ou expirada. Autentique-se novamente.",
      },
      401
    );
  }

  let incomingForm: FormData;
  try {
    incomingForm = await request.formData();
  } catch {
    return jsonNoStore(
      {
        code: "INVALID_MULTIPART_PAYLOAD",
        detail:
          "Não foi possível receber o arquivo PDF enviado (payload multipart interrompido ou acima do limite do servidor).",
      },
      400
    );
  }

  const arquivo = incomingForm.get("arquivo");
  if (!(arquivo instanceof Blob)) {
    return jsonNoStore(
      {
        code: "MISSING_PDF_FILE",
        detail: "Selecione um arquivo PDF válido para análise.",
      },
      422
    );
  }

  if (arquivo.size === 0) {
    return jsonNoStore(
      {
        code: "EMPTY_PDF_FILE",
        detail: "O arquivo PDF enviado está vazio (0 bytes).",
      },
      422
    );
  }

  if (arquivo.size > MAX_EDITAL_PDF_BYTES) {
    return jsonNoStore(
      {
        code: "PDF_EXCEEDS_25MB",
        detail: "O arquivo PDF excede o tamanho máximo permitido de 25 MB.",
      },
      413
    );
  }

  const upstreamForm = new FormData();
  const filename =
    "name" in arquivo && typeof arquivo.name === "string" ? arquivo.name : "edital.pdf";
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
    let parsed: Record<string, unknown> = {};
    try {
      const candidate = text ? JSON.parse(text) : {};
      parsed =
        typeof candidate === "object" && candidate !== null
          ? (candidate as Record<string, unknown>)
          : { detail: String(candidate) };
    } catch {
      parsed = {
        code: `UPSTREAM_HTTP_${upstream.status}`,
        detail: isHtmlBody(text)
          ? `O motor interno de extração retornou erro HTTP ${upstream.status} ao processar o PDF.`
          : (text || "Erro ao analisar PDF.").slice(0, 320),
      };
    }

    return jsonNoStore(parsed, upstream.status);
  } catch {
    return jsonNoStore(
      {
        code: "BACKEND_UNREACHABLE",
        detail: "Falha de comunicação entre o portal Next.js e o motor Python de extração de PDF.",
      },
      503
    );
  }
}
