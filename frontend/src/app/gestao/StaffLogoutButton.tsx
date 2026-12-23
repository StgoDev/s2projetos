"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function StaffLogoutButton() {
  const router = useRouter();
  const [encerrando, setEncerrando] = useState(false);

  async function handleLogout() {
    setEncerrando(true);
    try {
      await fetch("/api/gestao/auth/logout", { method: "POST" });
      router.push("/gestao/login");
      router.refresh();
    } finally {
      setEncerrando(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={encerrando}
      className="btn-outline-brand"
      style={{ width: "100%", marginTop: "1rem", cursor: "pointer" }}
    >
      {encerrando ? "Encerrando sessão..." : "Encerrar Sessão Administrativa"}
    </button>
  );
}
