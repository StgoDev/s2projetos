"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface StaffLogoutButtonProps {
  collapsed?: boolean;
}

export default function StaffLogoutButton({ collapsed = false }: StaffLogoutButtonProps) {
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
      title={collapsed ? "Encerrar Sessão Administrativa" : undefined}
      aria-label="Encerrar Sessão Administrativa"
      className="btn-outline-brand"
      style={{
        width: "100%",
        marginTop: "0.9rem",
        cursor: "pointer",
        padding: collapsed ? "0.58rem 0.35rem" : undefined,
      }}
    >
      {collapsed ? (
        <svg
          width={18}
          height={18}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      ) : encerrando ? (
        "Encerrando sessão..."
      ) : (
        "Encerrar Sessão Administrativa"
      )}
    </button>
  );
}
