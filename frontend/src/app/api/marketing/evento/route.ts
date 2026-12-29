import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const bodyText = await request.text();
    const upstream = await fetch(`${baseUrl}/marketing/trafego/evento`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyText,
      cache: "no-store",
    });
    const data = await upstream.json().catch(() => ({ ok: false }));
    return NextResponse.json(data, { status: upstream.status });
  } catch {
    return NextResponse.json({ ok: false }, { status: 202 });
  }
}
