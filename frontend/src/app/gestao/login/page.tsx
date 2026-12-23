import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { fetchStaffSession } from "@/lib/gestao-auth";
import StaffLoginForm from "./StaffLoginForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Login Administrativo — Gestão Interna",
  robots: { index: false, follow: false },
};

export default async function GestaoLoginPage() {
  const existing = await fetchStaffSession();
  if (existing) {
    redirect("/gestao");
  }

  return (
    <section aria-label="Autenticação administrativa">
      <p style={{ maxWidth: "640px", margin: "0 auto 1rem" }}>
        <Link href="/">← Retornar ao portal público</Link>
      </p>
      <StaffLoginForm isDev={process.env.NODE_ENV !== "production"} />
    </section>
  );
}
