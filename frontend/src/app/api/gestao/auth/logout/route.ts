import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { resolveSecureCookieFlag } from "@/lib/cookie-security";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  cookieStore.set(STAFF_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: resolveSecureCookieFlag(request),
    path: "/",
    maxAge: 0,
  });

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
