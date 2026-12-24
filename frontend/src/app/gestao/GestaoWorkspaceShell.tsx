"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import GestaoSidebarNav, { type SidebarNavGroup } from "./GestaoSidebarNav";
import StaffLogoutButton from "./StaffLogoutButton";

interface GestaoWorkspaceShellProps {
  username: string;
  roles: string[];
  groups: SidebarNavGroup[];
  initialCollapsed?: boolean;
  children: ReactNode;
}

const SIDEBAR_UI_COOKIE = "s2_gestao_sidebar";

function buildOperatorInitials(username: string): string {
  const parts = (username || "OP")
    .split(/[._\s-]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0] || "OP").slice(0, 2).toUpperCase();
}

export default function GestaoWorkspaceShell({
  username,
  roles,
  groups,
  initialCollapsed = false,
  children,
}: GestaoWorkspaceShellProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function persistSidebarUiState(nextCollapsed: boolean) {
    setCollapsed(nextCollapsed);
    // Persiste apenas o booleano visual da interface ("1" ou "0"), sem qualquer PII ou token (LGPD)
    document.cookie = `${SIDEBAR_UI_COOKIE}=${nextCollapsed ? "1" : "0"}; path=/gestao; max-age=2592000; SameSite=Lax`;
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        setCollapsed((prev) => {
          const next = !prev;
          document.cookie = `${SIDEBAR_UI_COOKIE}=${next ? "1" : "0"}; path=/gestao; max-age=2592000; SameSite=Lax`;
          return next;
        });
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const initials = buildOperatorInitials(username);

  return (
    <div className={collapsed ? "gestao-shell gestao-shell-collapsed" : "gestao-shell"}>
      {/* Barra compacta superior exclusiva para Mobile/Tablet (<= 920px) */}
      <div className="gestao-mobile-topbar">
        <div>
          <span style={{ fontSize: "0.75rem", color: "#94a3b8", display: "block" }}>
            Gestão Interna
          </span>
          <strong style={{ fontSize: "0.95rem" }}>{username}</strong>
        </div>

        <button
          type="button"
          className="gestao-mobile-toggle-btn"
          aria-expanded={mobileMenuOpen}
          aria-controls="gestao-sidebar-panel"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          {mobileMenuOpen ? "✕ Ocultar Menu" : "☰ Menu da Gestão"}
        </button>
      </div>

      <aside
        id="gestao-sidebar-panel"
        className={
          mobileMenuOpen
            ? "gestao-sidebar"
            : "gestao-sidebar gestao-sidebar-mobile-closed"
        }
        aria-label="Menu lateral de Gestão Interna"
      >
        <div className="gestao-sidebar-top-actions">
          {!collapsed ? (
            <span className="gestao-sidebar-brand-label">Menu Operacional</span>
          ) : null}

          <button
            type="button"
            className="gestao-collapse-btn"
            aria-expanded={!collapsed}
            aria-controls="gestao-sidebar-panel"
            title={
              collapsed
                ? "Expandir menu lateral (Atalho: Alt + M)"
                : "Recolher menu lateral para ampliar a tela (Atalho: Alt + M)"
            }
            onClick={() => persistSidebarUiState(!collapsed)}
          >
            {collapsed ? (
              <span aria-hidden="true">⟩</span>
            ) : (
              <>
                <span aria-hidden="true">⟨</span>
                <span>Recolher</span>
              </>
            )}
          </button>
        </div>

        {!collapsed ? (
          <div className="gestao-operator-box">
            <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>Operador Autenticado</div>
            <strong style={{ display: "block", fontSize: "1rem", margin: "0.15rem 0 0.35rem" }}>
              {username}
            </strong>
            <div>
              {roles.map((r) => (
                <span key={r} className="gestao-role-pill">
                  {r}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div
            className="gestao-operator-avatar-mini"
            title={`Operador: ${username} (${roles.join(", ")})`}
            aria-label={`Operador autenticado ${username}`}
          >
            {initials}
          </div>
        )}

        <GestaoSidebarNav
          groups={groups}
          collapsed={collapsed}
          onNavigate={() => setMobileMenuOpen(false)}
        />

        <StaffLogoutButton collapsed={collapsed} />
      </aside>

      <div className="gestao-main-content">{children}</div>
    </div>
  );
}
