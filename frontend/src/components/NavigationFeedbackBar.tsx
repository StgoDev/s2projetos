"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useSyncExternalStore } from "react";
import {
  AsyncActivityBus,
  InternalLinkClassifier,
  RouteTransitionBus,
} from "@/domain/ui/AsyncFeedbackTracker";

function NavigationFeedbackTrackerInner() {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() || "";
  const latestLocationRef = useRef({ pathname, searchKey });
  latestLocationRef.current = { pathname, searchKey };

  const activeAsyncActions = useSyncExternalStore(
    AsyncActivityBus.subscribe,
    AsyncActivityBus.getActiveCount,
    AsyncActivityBus.getServerSnapshot
  );

  const isRouteNavigating = useSyncExternalStore(
    RouteTransitionBus.subscribe,
    RouteTransitionBus.isNavigating,
    RouteTransitionBus.getServerSnapshot
  );

  // Sincroniza o término da transição de rota quando o novo segmento termina de montar
  // (se houver loading.tsx ativo, o SuspenseActivityBeacon mantém activeAsyncActions > 0 até o fim do SSR)
  useEffect(() => {
    RouteTransitionBus.syncRenderedLocation(pathname, searchKey);
  }, [pathname, searchKey]);

  useEffect(() => {
    function handleDocumentClick(e: MouseEvent) {
      const targetEl = e.target as Element | null;
      const anchor = targetEl?.closest("a");
      if (!anchor) return;

      const rawHref = anchor.getAttribute("href");
      const shouldShow = InternalLinkClassifier.shouldTriggerRouteFeedback({
        href: rawHref,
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
        RouteTransitionBus.beginTo(
          rawHref,
          window.location.pathname,
          window.location.search,
          window.location.origin
        );
      }
    }

    function handlePopState() {
      const { pathname: renderedPath, searchKey: renderedSearch } =
        latestLocationRef.current;
      const browserKey = RouteTransitionBus.normalizeRouteKey(
        window.location.pathname,
        window.location.search
      );
      const renderedKey = RouteTransitionBus.normalizeRouteKey(
        renderedPath,
        renderedSearch
      );
      if (browserKey !== renderedKey) {
        RouteTransitionBus.beginTo(
          `${window.location.pathname}${window.location.search}`,
          renderedPath,
          renderedSearch,
          window.location.origin
        );
      }
    }

    document.addEventListener("click", handleDocumentClick, true);
    window.addEventListener("popstate", handlePopState);
    return () => {
      document.removeEventListener("click", handleDocumentClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  const isProcessing = isRouteNavigating || activeAsyncActions > 0;

  if (!isProcessing) {
    return null;
  }

  return (
    <>
      <div
        className="top-nav-progress"
        role="progressbar"
        aria-label={
          activeAsyncActions > 0
            ? "Processando solicitação no servidor"
            : "Carregando próxima página"
        }
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="top-nav-progress-bar" />
      </div>

      <div
        className="center-nav-loader-backdrop"
        role="status"
        aria-live="polite"
        aria-label={
          activeAsyncActions > 0 ? "Processando solicitação" : "Carregando página"
        }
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
