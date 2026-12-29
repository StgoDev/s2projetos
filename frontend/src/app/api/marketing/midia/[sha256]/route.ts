import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ sha256: string }> }
) {
  const { sha256 } = await context.params;
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(
      `${baseUrl}/marketing/midia/${encodeURIComponent(sha256)}`,
      { cache: "no-store" }
    );

    if (!upstream.ok) {
      return NextResponse.json(
        { detail: "Imagem de compartilhamento não disponível." },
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
        "Cache-Control": "public, max-age=86400, immutable",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao carregar imagem de compartilhamento." },
      { status: 503 }
    );
  }
}
