import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveSecureCookieFlag } from "@/lib/cookie-security";

const SESSION_COOKIE = "s2_candidato_session";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: resolveSecureCookieFlag(request),
    path: "/",
    maxAge: 0,
  });

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
