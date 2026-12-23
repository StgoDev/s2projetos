"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface SidebarNavGroup {
  groupLabel: string;
  items: {
    href: string;
    label: string;
    exact?: boolean;
  }[];
}

interface GestaoSidebarNavProps {
  groups: SidebarNavGroup[];
}

export default function GestaoSidebarNav({ groups }: GestaoSidebarNavProps) {
  const pathname = usePathname() || "/gestao";

  const allHrefs = groups.flatMap((g) => g.items.map((it) => it.href));
  const matchingHrefs = allHrefs.filter(
    (href) => pathname === href || pathname.startsWith(`${href}/`)
  );
  const activeHref = matchingHrefs.sort((a, b) => b.length - a.length)[0] || "";

  return (
    <nav aria-label="Módulos administrativos autorizados">
      {groups.map((group) => (
        <div key={group.groupLabel} className="gestao-menu-group">
          <span className="gestao-menu-group-label">{group.groupLabel}</span>
          <ul className="gestao-menu-list">
            {group.items.map((item) => {
              const active = item.href === activeHref;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={
                      active ? "gestao-menu-link gestao-menu-link-active" : "gestao-menu-link"
                    }
                  >
                    <span>{item.label}</span>
                    {active ? (
                      <span className="gestao-menu-active-dot" aria-hidden="true" />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
