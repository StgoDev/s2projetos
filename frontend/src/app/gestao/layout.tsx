import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { fetchStaffSession, hasAnyStaffRole } from "@/lib/gestao-auth";
import type { SidebarNavGroup } from "./GestaoSidebarNav";
import GestaoWorkspaceShell from "./GestaoWorkspaceShell";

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
  {
    groupLabel: "Marketing & Institucional",
    items: [
      {
        href: "/gestao/marketing",
        label: "Hero, Notícias, Dados & Tráfego",
        roles: [
          "MARKETING_COMUNICACAO",
          "GESTOR_EDITAL",
          "HOMOLOGADOR",
          "AUDITOR_CONTROLE_INTERNO",
        ],
      },
    ],
  },
];

export default async function GestaoLayout({ children }: { children: ReactNode }) {
  const session = await fetchStaffSession();

  if (!session) {
    return <>{children}</>;
  }

  const cookieStore = await cookies();
  const initialCollapsed = cookieStore.get("s2_gestao_sidebar")?.value === "1";

  const { operador } = session;
  const visibleGroups: SidebarNavGroup[] = MENU_GROUPS.map((group) => ({
    groupLabel: group.groupLabel,
    items: group.items
      .filter((item) => !item.roles || hasAnyStaffRole(operador.roles, item.roles))
      .map(({ href, label, exact }) => ({ href, label, exact })),
  })).filter((group) => group.items.length > 0);

  return (
    <GestaoWorkspaceShell
      username={operador.username}
      roles={operador.roles}
      groups={visibleGroups}
      initialCollapsed={initialCollapsed}
    >
      {children}
    </GestaoWorkspaceShell>
  );
}
