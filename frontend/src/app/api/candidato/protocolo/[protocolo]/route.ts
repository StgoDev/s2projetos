import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ protocolo: string }> }
) {
  const { protocolo } = await context.params;
  const cleanProtocolo = (protocolo || "").trim().toUpperCase();

  if (!cleanProtocolo || cleanProtocolo.length < 4) {
    return NextResponse.json(
      { detail: "Informe um número de protocolo válido para consulta." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/inscricoes/protocolo/${encodeURIComponent(cleanProtocolo)}`,
      { cache: "no-store" }
    );

    if (upstream.status === 404) {
      return NextResponse.json(
        {
          detail: `Nenhum registro foi encontrado para o protocolo "${cleanProtocolo}".`,
        },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const data = await upstream.json();
    return NextResponse.json(data, {
      status: upstream.status,
      headers: NO_STORE_HEADERS,
    });
  } catch {
    return NextResponse.json(
      {
        detail:
          "Serviço de consulta de protocolos temporariamente indisponível. Tente novamente em instantes.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}
