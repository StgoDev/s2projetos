import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { MarketingGeoBffAdapter } from "@/lib/marketing-geo-bff";

export async function POST(request: NextRequest) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  const geoCtx = MarketingGeoBffAdapter.extractFromRequest(request);

  try {
    const bodyText = await request.text();
    const upstream = await fetch(`${baseUrl}/marketing/trafego/evento`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...geoCtx.forwardHeaders,
      },
      body: bodyText,
      cache: "no-store",
    });

    const data = (await upstream.json().catch(() => ({ ok: false }))) as {
      ok?: boolean;
      uf_detectada?: string;
      macro_regiao?: string;
    };

    const resp = NextResponse.json(data, { status: upstream.status });
    MarketingGeoBffAdapter.syncGeoCookieOnResponse({
      response: resp,
      allowGeoCookie: geoCtx.allowGeoCookie,
      ufDetectada: data.uf_detectada,
      macroRegiao: data.macro_regiao,
    });
    return resp;
  } catch {
    return NextResponse.json({ ok: false }, { status: 202 });
  }
}
