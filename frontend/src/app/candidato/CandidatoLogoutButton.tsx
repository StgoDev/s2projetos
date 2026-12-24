"use client";

import AsyncActionButton from "@/components/AsyncActionButton";
import { useAsyncAction } from "@/hooks/useAsyncAction";

export default function CandidatoLogoutButton() {
  const { isActionBusy, runAction } = useAsyncAction();

  async function handleLogout() {
    await runAction(
      "candidato-logout",
      "Encerrando sua sessão...",
      async () => {
        await fetch("/api/candidato/logout", { method: "POST" });
        return true;
      },
      { redirectTo: "/candidato" }
    );
  }

  return (
    <AsyncActionButton
      type="button"
      onClick={handleLogout}
      loading={isActionBusy("candidato-logout")}
      loadingLabel="Encerrando sessão..."
      className="btn-secondary"
      style={{ cursor: "pointer" }}
    >
      Sair da Conta
    </AsyncActionButton>
  );
}
