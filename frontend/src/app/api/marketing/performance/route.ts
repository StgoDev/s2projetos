import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { MarketingGeoBffAdapter } from "@/lib/marketing-geo-bff";

export async function POST(request: NextRequest) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  const geoCtx = MarketingGeoBffAdapter.extractFromRequest(request);

  try {
    const body = await request.json();
    const upstream = await fetch(`${baseUrl}/marketing/telemetria/performance`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...geoCtx.forwardHeaders,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!upstream.ok) {
      return NextResponse.json({ ok: false }, { status: 202 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 202 });
  }
}
