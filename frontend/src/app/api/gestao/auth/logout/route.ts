import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { STAFF_SESSION_COOKIE } from "@/lib/gestao-auth";

export async function POST() {
  const cookieStore = await cookies();
  cookieStore.set(STAFF_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });

  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "private, no-store, max-age=0" } }
  );
}
