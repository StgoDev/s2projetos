/**
 * Domínio Orientado a Objetos para Controle de Feedback em Tempo Real (SOLID / Regra 05 & Regra 06).
 *
 * `AsyncOperationState` (Value Object imutável):
 * - Rastreia qual ação específica (`actionKey`) está em execução;
 * - Diferencia a fase de processamento na API Python (`EXECUTING`) da fase de atualização RSC (`REFRESHING_VIEW`);
 * - Sinaliza operações que ultrapassam 2.5s (`isLongRunning`) para tranquilizar o usuário.
 */

export type AsyncOperationPhase = "IDLE" | "EXECUTING" | "REFRESHING_VIEW";

export const LONG_RUNNING_THRESHOLD_MS = 2500;
export const MIN_PROCESSING_VISUAL_MS = 280;

/**
 * Barramento global observável (compatível com `useSyncExternalStore`) para exibir
 * automaticamente a Tela Global de Processando (`NavigationFeedbackBar`) durante
 * qualquer ação assíncrona em execução na plataforma.
 */
export class AsyncActivityBus {
  private static readonly activeTokens = new Map<string, string>();
  private static readonly listeners = new Set<() => void>();
  private static sequence = 0;

  public static begin(label = "Processando solicitação..."): string {
    AsyncActivityBus.sequence += 1;
    const token = `async-op-${AsyncActivityBus.sequence}`;
    AsyncActivityBus.activeTokens.set(token, label);
    AsyncActivityBus.emit();
    return token;
  }

  public static end(token: string | null | undefined): void {
    if (!token) return;
    if (AsyncActivityBus.activeTokens.delete(token)) {
      AsyncActivityBus.emit();
    }
  }

  public static subscribe(listener: () => void): () => void {
    AsyncActivityBus.listeners.add(listener);
    return () => {
      AsyncActivityBus.listeners.delete(listener);
    };
  }

  public static getActiveCount(): number {
    return AsyncActivityBus.activeTokens.size;
  }

  public static getServerSnapshot(): number {
    return 0;
  }

  private static emit(): void {
    for (const listener of AsyncActivityBus.listeners) {
      listener();
    }
  }
}

/**
 * Barramento global observável (SOLID SRP) para rastrear transições de rota
 * iniciadas por cliques em `<Link>`/`<a>`, redirecionamentos programáticos
 * (`router.push` / `router.replace`) e histórico do navegador (`popstate`).
 */
export class RouteTransitionBus {
  private static active = false;
  private static originRouteKey = "";
  private static targetRouteKey: string | null = null;
  private static safetyTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly listeners = new Set<() => void>();

  public static normalizeRouteKey(pathname: string, search: string): string {
    const cleanPath =
      pathname && pathname !== "/" ? pathname.replace(/\/+$/, "") : "/";
    const rawSearch = (search || "").trim();
    const cleanSearch = rawSearch
      ? rawSearch.startsWith("?")
        ? rawSearch
        : `?${rawSearch}`
      : "";
    return `${cleanPath}${cleanSearch}`;
  }

  public static beginTo(
    rawHref?: string | null,
    currentPathname = "/",
    currentSearch = "",
    currentOrigin = "http://localhost:3000"
  ): void {
    const originKey = RouteTransitionBus.normalizeRouteKey(
      currentPathname,
      currentSearch
    );
    let resolvedTarget: string | null = null;

    if (rawHref && rawHref.trim()) {
      try {
        const parsed = new URL(rawHref.trim(), currentOrigin);
        resolvedTarget = RouteTransitionBus.normalizeRouteKey(
          parsed.pathname,
          parsed.search
        );
      } catch {
        resolvedTarget = null;
      }
    }

    if (resolvedTarget && resolvedTarget === originKey) {
      return;
    }

    RouteTransitionBus.originRouteKey = originKey;
    RouteTransitionBus.targetRouteKey = resolvedTarget;
    RouteTransitionBus.active = true;
    RouteTransitionBus.armSafetyTimeout();
    RouteTransitionBus.emit();
  }

  public static syncRenderedLocation(pathname: string, search: string): void {
    if (!RouteTransitionBus.active) return;
    const renderedKey = RouteTransitionBus.normalizeRouteKey(pathname, search);

    // Encerra assim que o App Router renderizar uma rota/query distinta da origem
    // (cobre tanto chegada exata ao alvo quanto redirect server-side ex.: /gestao -> /gestao/login)
    if (
      renderedKey !== RouteTransitionBus.originRouteKey ||
      (RouteTransitionBus.targetRouteKey !== null &&
        renderedKey === RouteTransitionBus.targetRouteKey)
    ) {
      RouteTransitionBus.end();
    }
  }

  public static end(): void {
    if (RouteTransitionBus.safetyTimer !== null) {
      clearTimeout(RouteTransitionBus.safetyTimer);
      RouteTransitionBus.safetyTimer = null;
    }
    if (!RouteTransitionBus.active) return;
    RouteTransitionBus.active = false;
    RouteTransitionBus.originRouteKey = "";
    RouteTransitionBus.targetRouteKey = null;
    RouteTransitionBus.emit();
  }

  public static isNavigating(): boolean {
    return RouteTransitionBus.active;
  }

  public static getServerSnapshot(): boolean {
    return false;
  }

  public static subscribe(listener: () => void): () => void {
    RouteTransitionBus.listeners.add(listener);
    return () => {
      RouteTransitionBus.listeners.delete(listener);
    };
  }

  private static armSafetyTimeout(): void {
    if (RouteTransitionBus.safetyTimer !== null) {
      clearTimeout(RouteTransitionBus.safetyTimer);
    }
    RouteTransitionBus.safetyTimer = setTimeout(() => {
      RouteTransitionBus.end();
    }, 12_000);
  }

  private static emit(): void {
    for (const listener of RouteTransitionBus.listeners) {
      listener();
    }
  }
}

export class AsyncOperationState {
  public readonly phase: AsyncOperationPhase;
  public readonly actionKey: string;
  public readonly label: string;
  public readonly isLongRunning: boolean;

  private constructor(params: {
    phase: AsyncOperationPhase;
    actionKey?: string;
    label?: string;
    isLongRunning?: boolean;
  }) {
    this.phase = params.phase;
    this.actionKey = params.actionKey ?? "";
    this.label = params.label ?? "";
    this.isLongRunning = Boolean(params.isLongRunning);
  }

  public static idle(): AsyncOperationState {
    return new AsyncOperationState({ phase: "IDLE" });
  }

  public static executing(actionKey: string, label: string): AsyncOperationState {
    return new AsyncOperationState({
      phase: "EXECUTING",
      actionKey,
      label,
      isLongRunning: false,
    });
  }

  public static refreshingView(actionKey: string, label: string, isLongRunning = false): AsyncOperationState {
    return new AsyncOperationState({
      phase: "REFRESHING_VIEW",
      actionKey,
      label,
      isLongRunning,
    });
  }

  public withLongRunningFlag(): AsyncOperationState {
    if (this.phase === "IDLE" || this.isLongRunning) {
      return this;
    }
    return new AsyncOperationState({
      phase: this.phase,
      actionKey: this.actionKey,
      label: this.label,
      isLongRunning: true,
    });
  }

  public get isBusy(): boolean {
    return this.phase !== "IDLE";
  }

  public isKeyBusy(key: string): boolean {
    return this.phase !== "IDLE" && this.actionKey === key;
  }

  public get bannerNotice(): string {
    if (this.phase === "IDLE") return "";
    if (this.isLongRunning) {
      return `${this.label} — Processando com segurança no servidor, aguarde a conclusão...`;
    }
    if (this.phase === "REFRESHING_VIEW") {
      return `${this.label} — Atualizando informações na tela...`;
    }
    return this.label;
  }
}

export class InternalLinkClassifier {
  /**
   * Determina de forma pura e testável se um clique em `<a>` dispara navegação interna de rota Next.js
   * que deve acionar imediatamente a barra global de progresso.
   */
  public static shouldTriggerRouteFeedback(params: {
    href: string | null;
    target: string | null;
    hasDownloadAttr: boolean;
    defaultPrevented: boolean;
    button: number;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    currentPathname: string;
    currentSearch: string;
    currentOrigin: string;
  }): boolean {
    if (params.defaultPrevented || params.button !== 0) return false;
    if (params.metaKey || params.ctrlKey || params.shiftKey || params.altKey) return false;
    if (params.hasDownloadAttr) return false;
    if (params.target && params.target !== "_self") return false;

    const rawHref = (params.href || "").trim();
    if (
      !rawHref ||
      rawHref.startsWith("#") ||
      rawHref.startsWith("mailto:") ||
      rawHref.startsWith("tel:") ||
      rawHref.startsWith("javascript:")
    ) {
      return false;
    }

    let url: URL;
    try {
      url = new URL(rawHref, params.currentOrigin);
    } catch {
      return false;
    }

    if (url.origin !== params.currentOrigin) {
      return false;
    }

    // Downloads/streams diretos da BFF (/api/...) não são transições de página React
    if (url.pathname.startsWith("/api/")) {
      return false;
    }

    // Mesmo pathname e mesma query (ex.: salto de âncora /#sobre na própria página) não espera RSC
    if (url.pathname === params.currentPathname && url.search === params.currentSearch) {
      return false;
    }

    return true;
  }
}
