"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function CandidatoLogoutButton() {
  const router = useRouter();
  const [saindo, setSaindo] = useState(false);

  async function handleLogout() {
    setSaindo(true);
    try {
      await fetch("/api/candidato/logout", { method: "POST" });
      router.push("/candidato");
      router.refresh();
    } finally {
      setSaindo(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={saindo}
      className="btn-secondary"
      style={{ cursor: "pointer" }}
    >
      {saindo ? "Encerrando..." : "Sair da Conta"}
    </button>
  );
}
