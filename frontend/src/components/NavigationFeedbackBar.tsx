"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { InternalLinkClassifier } from "@/domain/ui/AsyncFeedbackTracker";

function NavigationFeedbackTrackerInner() {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() || "";
  const [navigating, setNavigating] = useState(false);

  // Encerra imediatamente o indicador assim que a nova rota/query termina de montar
  useEffect(() => {
    setNavigating(false);
  }, [pathname, searchKey]);

  // Fallback de segurança para nunca manter o indicador preso caso uma navegação seja abortada
  useEffect(() => {
    if (!navigating) return;
    const safetyTimer = window.setTimeout(() => setNavigating(false), 12_000);
    return () => window.clearTimeout(safetyTimer);
  }, [navigating]);

  useEffect(() => {
    function handleDocumentClick(e: MouseEvent) {
      const targetEl = e.target as Element | null;
      const anchor = targetEl?.closest("a");
      if (!anchor) return;

      const shouldShow = InternalLinkClassifier.shouldTriggerRouteFeedback({
        href: anchor.getAttribute("href"),
        target: anchor.getAttribute("target"),
        hasDownloadAttr: anchor.hasAttribute("download"),
        defaultPrevented: e.defaultPrevented,
        button: e.button,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        currentPathname: window.location.pathname,
        currentSearch: window.location.search,
        currentOrigin: window.location.origin,
      });

      if (shouldShow) {
        setNavigating(true);
      }
    }

    document.addEventListener("click", handleDocumentClick, true);
    return () => document.removeEventListener("click", handleDocumentClick, true);
  }, []);

  if (!navigating) {
    return null;
  }

  return (
    <>
      <div
        className="top-nav-progress"
        role="progressbar"
        aria-label="Carregando próxima página"
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="top-nav-progress-bar" />
      </div>

      <div
        className="center-nav-loader-backdrop"
        role="status"
        aria-live="polite"
        aria-label="Carregando página"
      >
        <div className="center-nav-loader-badge">
          <span className="center-nav-spinner" aria-hidden="true" />
        </div>
      </div>
    </>
  );
}

export default function NavigationFeedbackBar() {
  return (
    <Suspense fallback={null}>
      <NavigationFeedbackTrackerInner />
    </Suspense>
  );
}
