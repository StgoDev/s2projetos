import { cookies } from "next/headers";
import { NextResponse } from "next/server";

const SESSION_COOKIE = "s2_candidato_session";

export async function POST() {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
