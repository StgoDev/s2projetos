import type { ReactNode } from "react";
import { fetchStaffSession, hasAnyStaffRole } from "@/lib/gestao-auth";
import GestaoSidebarNav from "./GestaoSidebarNav";
import type { SidebarNavGroup } from "./GestaoSidebarNav";
import StaffLogoutButton from "./StaffLogoutButton";

interface RawNavItem {
  href: string;
  label: string;
  exact?: boolean;
  roles?: string[];
}

interface RawNavGroup {
  groupLabel: string;
  items: RawNavItem[];
}

const MENU_GROUPS: RawNavGroup[] = [
  {
    groupLabel: "Painel Geral",
    items: [
      {
        href: "/gestao",
        label: "Visão Executiva & Indicadores",
        exact: true,
      },
    ],
  },
  {
    groupLabel: "Gestão de Editais",
    items: [
      {
        href: "/gestao/editais",
        label: "Editais Cadastrados & Homologação",
        exact: true,
        roles: ["GESTOR_EDITAL", "HOMOLOGADOR", "AUDITOR_CONTROLE_INTERNO"],
      },
      {
        href: "/gestao/editais/novo",
        label: "Cadastrar Novo Edital (PDF)",
        roles: ["GESTOR_EDITAL"],
      },
    ],
  },
  {
    groupLabel: "Operação dos Certames",
    items: [
      {
        href: "/gestao/inscricoes",
        label: "Inscrições, Isenções & Financeiro",
        roles: ["GESTOR_EDITAL", "FINANCEIRO", "HOMOLOGADOR", "AUDITOR_CONTROLE_INTERNO"],
      },
      {
        href: "/gestao/correcao-cega",
        label: "Correção às Cegas (Banca)",
        roles: ["AVALIADOR", "HOMOLOGADOR"],
      },
      {
        href: "/gestao/comissoes",
        label: "Bancas Cotas & Perícia PcD",
        roles: ["COMISSAO_COTAS", "PERICIA_PCD", "AUDITOR_CONTROLE_INTERNO"],
      },
      {
        href: "/gestao/recursos",
        label: "Recursos, Gabarito & Snapshots",
        roles: ["AVALIADOR", "GESTOR_EDITAL", "HOMOLOGADOR", "AUDITOR_CONTROLE_INTERNO"],
      },
      {
        href: "/gestao/convocacao",
        label: "Convocação RH & Trilha Auditoria",
        roles: ["RH_ORGAO", "HOMOLOGADOR", "AUDITOR_CONTROLE_INTERNO"],
      },
    ],
  },
];

export default async function GestaoLayout({ children }: { children: ReactNode }) {
  const session = await fetchStaffSession();

  if (!session) {
    return <>{children}</>;
  }

  const { operador } = session;
  const visibleGroups: SidebarNavGroup[] = MENU_GROUPS.map((group) => ({
    groupLabel: group.groupLabel,
    items: group.items
      .filter((item) => !item.roles || hasAnyStaffRole(operador.roles, item.roles))
      .map(({ href, label, exact }) => ({ href, label, exact })),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="gestao-shell">
      <aside className="gestao-sidebar" aria-label="Menu lateral de Gestão Interna">
        <div className="gestao-operator-box">
          <div style={{ fontSize: "0.78rem", color: "#cbd5e1" }}>Operador Autenticado</div>
          <strong style={{ display: "block", fontSize: "1rem", margin: "0.15rem 0 0.35rem" }}>
            {operador.username}
          </strong>
          <div>
            {operador.roles.map((r) => (
              <span key={r} className="gestao-role-pill">
                {r}
              </span>
            ))}
          </div>
        </div>

        <GestaoSidebarNav groups={visibleGroups} />

        <StaffLogoutButton />
      </aside>

      <div>{children}</div>
    </div>
  );
}
