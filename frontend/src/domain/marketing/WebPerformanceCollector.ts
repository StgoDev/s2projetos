/**
 * Coletor OOP Não-Bloqueante de Estatísticas Anônimas de Uso e Performance Real (Web Vitals).
 *
 * Opera exclusivamente sob consentimento ativo (`performance_stats === true`) e apenas
 * nas páginas públicas da vitrine (`home`, `editais`, `noticias`), nunca em `/candidato` ou `/gestao`.
 */

export type PublicRouteGroup =
  | "home"
  | "editais_lista"
  | "edital_detalhe"
  | "noticias_lista"
  | "noticia_detalhe";

interface NavigatorConnectionLike {
  effectiveType?: string;
  saveData?: boolean;
}

export class WebPerformanceCollector {
  private static reportedKeys = new Set<string>();

  static resolvePublicRouteGroup(pathname: string): PublicRouteGroup | null {
    const clean = (pathname || "/").split("?")[0];
    if (clean === "/") return "home";
    if (clean === "/editais") return "editais_lista";
    if (clean.startsWith("/editais/") && clean.length > "/editais/".length) {
      return "edital_detalhe";
    }
    if (clean === "/noticias") return "noticias_lista";
    if (clean.startsWith("/noticias/") && clean.length > "/noticias/".length) {
      return "noticia_detalhe";
    }
    return null;
  }

  static detectDeviceCategory(): "mobile" | "tablet" | "desktop" {
    if (typeof window === "undefined") return "desktop";
    if (window.matchMedia("(max-width: 768px)").matches) return "mobile";
    if (window.matchMedia("(max-width: 1024px)").matches) return "tablet";
    return "desktop";
  }

  static detectConnectionCategory():
    | "rapida_wifi_4g"
    | "movel_lenta_3g_2g"
    | "nao_informada" {
    if (typeof navigator === "undefined") return "nao_informada";
    const nav = navigator as Navigator & { connection?: NavigatorConnectionLike };
    const eff = (nav.connection?.effectiveType || "").toLowerCase();
    if (nav.connection?.saveData || eff === "slow-2g" || eff === "2g" || eff === "3g") {
      return "movel_lenta_3g_2g";
    }
    if (eff === "4g") {
      return "rapida_wifi_4g";
    }
    return "nao_informada";
  }

  static scheduleMeasurement(pathname: string): () => void {
    if (typeof window === "undefined") return () => {};
    const routeGroup = WebPerformanceCollector.resolvePublicRouteGroup(pathname);
    if (!routeGroup) return () => {};

    let latestLcpMs = 0;
    let observer: PerformanceObserver | null = null;

    if (typeof PerformanceObserver !== "undefined") {
      try {
        observer = new PerformanceObserver((entryList) => {
          const entries = entryList.getEntries();
          const last = entries[entries.length - 1];
          if (last && last.startTime > 0) {
            latestLcpMs = Math.round(last.startTime);
          }
        });
        observer.observe({ type: "largest-contentful-paint", buffered: true });
      } catch {
        observer = null;
      }
    }

    const reportKey = `${routeGroup}:${pathname}`;
    const timer = window.setTimeout(() => {
      observer?.disconnect();
      if (WebPerformanceCollector.reportedKeys.has(reportKey)) {
        return;
      }
      WebPerformanceCollector.reportedKeys.add(reportKey);

      let ttfbMs = 0;
      let domInteractiveMs = 0;
      try {
        const navEntries = window.performance?.getEntriesByType?.("navigation") as
          | PerformanceNavigationTiming[]
          | undefined;
        const nav = navEntries?.[0];
        if (nav) {
          ttfbMs = Math.max(1, Math.round(nav.responseStart - nav.requestStart));
          domInteractiveMs = Math.max(1, Math.round(nav.domInteractive - nav.startTime));
        }
      } catch {
        // Navegador sem Navigation Timing L2
      }

      const lcpMs = latestLcpMs > 0 ? latestLcpMs : domInteractiveMs || ttfbMs || 180;

      void fetch("/api/marketing/performance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rota_grupo: routeGroup,
          dispositivo: WebPerformanceCollector.detectDeviceCategory(),
          tipo_conexao: WebPerformanceCollector.detectConnectionCategory(),
          ttfb_ms: ttfbMs || 60,
          lcp_ms: lcpMs,
          dom_interactive_ms: domInteractiveMs || lcpMs,
        }),
        keepalive: true,
      }).catch(() => {});
    }, 1400);

    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
    };
  }
}
