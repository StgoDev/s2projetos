"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import InlineSpinner from "@/components/InlineSpinner";
import { RouteTransitionBus } from "@/domain/ui/AsyncFeedbackTracker";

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
  collapsed?: boolean;
  onNavigate?: () => void;
}

function renderModuleIcon(href: string): ReactNode {
  const commonProps = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  if (href === "/gestao") {
    return (
      <svg {...commonProps}>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
      </svg>
    );
  }
  if (href === "/gestao/editais/novo") {
    return (
      <svg {...commonProps}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="12" y1="18" x2="12" y2="12" />
        <line x1="9" y1="15" x2="15" y2="15" />
      </svg>
    );
  }
  if (href === "/gestao/editais") {
    return (
      <svg {...commonProps}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="8" y1="13" x2="16" y2="13" />
        <line x1="8" y1="17" x2="16" y2="17" />
      </svg>
    );
  }
  if (href === "/gestao/inscricoes") {
    return (
      <svg {...commonProps}>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    );
  }
  if (href === "/gestao/correcao-cega") {
    return (
      <svg {...commonProps}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <polyline points="9 12 11 14 15 10" />
      </svg>
    );
  }
  if (href === "/gestao/comissoes") {
    return (
      <svg {...commonProps}>
        <circle cx="12" cy="8" r="5" />
        <path d="M20 21a8 8 0 0 0-16 0" />
      </svg>
    );
  }
  if (href === "/gestao/recursos") {
    return (
      <svg {...commonProps}>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  return (
    <svg {...commonProps}>
      <polyline points="9 11 12 14 22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </svg>
  );
}

function SidebarLocationWatcher({ onSettled }: { onSettled: () => void }) {
  const pathname = usePathname() || "/gestao";
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() || "";

  useEffect(() => {
    onSettled();
  }, [pathname, searchKey, onSettled]);

  return null;
}

export default function GestaoSidebarNav({
  groups,
  collapsed = false,
  onNavigate,
}: GestaoSidebarNavProps) {
  const pathname = usePathname() || "/gestao";
  const [pendingHref, setPendingHref] = useState("");
  const clearPendingHref = useCallback(() => {
    setPendingHref("");
  }, []);
  const isRouteNavigating = useSyncExternalStore(
    RouteTransitionBus.subscribe,
    RouteTransitionBus.isNavigating,
    RouteTransitionBus.getServerSnapshot
  );

  useEffect(() => {
    setPendingHref("");
  }, [pathname]);

  useEffect(() => {
    if (!isRouteNavigating) {
      setPendingHref("");
    }
  }, [isRouteNavigating]);

  const allHrefs = groups.flatMap((g) => g.items.map((it) => it.href));
  const matchingHrefs = allHrefs.filter(
    (href) => pathname === href || pathname.startsWith(`${href}/`)
  );
  const activeHref = matchingHrefs.sort((a, b) => b.length - a.length)[0] || "";

  return (
    <nav aria-label="Módulos administrativos autorizados">
      <Suspense fallback={null}>
        <SidebarLocationWatcher onSettled={clearPendingHref} />
      </Suspense>
      {groups.map((group) => (
        <div key={group.groupLabel} className="gestao-menu-group">
          {!collapsed ? (
            <span className="gestao-menu-group-label">{group.groupLabel}</span>
          ) : null}
          <ul className="gestao-menu-list">
            {group.items.map((item) => {
              const active = item.href === activeHref;
              const isNavigatingHere = pendingHref === item.href;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    title={collapsed ? `${item.label} (${group.groupLabel})` : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    aria-busy={isNavigatingHere}
                    onClick={() => {
                      const currentRouteKey =
                        typeof window !== "undefined"
                          ? RouteTransitionBus.normalizeRouteKey(
                              window.location.pathname,
                              window.location.search
                            )
                          : pathname;
                      const targetRouteKey = RouteTransitionBus.normalizeRouteKey(
                        item.href,
                        ""
                      );
                      if (targetRouteKey !== currentRouteKey) {
                        setPendingHref(item.href);
                      }
                      onNavigate?.();
                    }}
                    className={
                      active || isNavigatingHere
                        ? "gestao-menu-link gestao-menu-link-active"
                        : "gestao-menu-link"
                    }
                  >
                    <span className="gestao-menu-link-main">
                      <span className="gestao-menu-icon">
                        {isNavigatingHere ? (
                          <InlineSpinner size={16} />
                        ) : (
                          renderModuleIcon(item.href)
                        )}
                      </span>
                      {!collapsed ? (
                        <span>
                          {isNavigatingHere ? `Abrindo ${item.label}...` : item.label}
                        </span>
                      ) : null}
                    </span>
                    {active && !collapsed && !isNavigatingHere ? (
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
