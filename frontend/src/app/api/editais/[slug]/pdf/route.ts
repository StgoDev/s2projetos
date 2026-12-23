import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";

  try {
    const upstream = await fetch(`${baseUrl}/editais/${encodeURIComponent(slug)}/pdf`, {
      cache: "no-store",
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { detail: "Edital em PDF não disponível para download público." },
        { status: upstream.status }
      );
    }

    const pdfBuffer = await upstream.arrayBuffer();
    const shaHeader = upstream.headers.get("x-document-sha256") || "";
    const dispHeader =
      upstream.headers.get("content-disposition") || `inline; filename="${slug}.pdf"`;

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": dispHeader,
        ...(shaHeader ? { "X-Document-SHA256": shaHeader } : {}),
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch {
    return NextResponse.json(
      { detail: "Falha ao obter o PDF oficial do edital." },
      { status: 503 }
    );
  }
}
