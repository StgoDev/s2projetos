"use client";

import InlineSpinner from "@/components/InlineSpinner";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface StaffLogoutButtonProps {
  collapsed?: boolean;
}

export default function StaffLogoutButton({ collapsed = false }: StaffLogoutButtonProps) {
  const { isActionBusy, runAction } = useAsyncAction();
  const encerrando = isActionBusy("staff-logout");

  async function handleLogout() {
    await runAction(
      "staff-logout",
      "Encerrando sessão administrativa...",
      async () => {
        await fetch("/api/gestao/auth/logout", { method: "POST" });
        return true;
      },
      { redirectTo: "/gestao/login" }
    );
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={encerrando}
      aria-busy={encerrando}
      title={collapsed ? "Encerrar Sessão Administrativa" : undefined}
      aria-label="Encerrar Sessão Administrativa"
      className="btn-outline-brand async-action-btn"
      style={{
        width: "100%",
        marginTop: "0.9rem",
        cursor: encerrando ? "wait" : "pointer",
        padding: collapsed ? "0.58rem 0.35rem" : undefined,
      }}
    >
      {collapsed ? (
        encerrando ? (
          <InlineSpinner size={16} />
        ) : (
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
        )
      ) : encerrando ? (
        <>
          <InlineSpinner size={15} />
          <span>Encerrando sessão...</span>
        </>
      ) : (
        "Encerrar Sessão Administrativa"
      )}
    </button>
  );
}
