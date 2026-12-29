"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  AsyncActivityBus,
  AsyncOperationState,
  LONG_RUNNING_THRESHOLD_MS,
  MIN_PROCESSING_VISUAL_MS,
  RouteTransitionBus,
} from "@/domain/ui/AsyncFeedbackTracker";

export interface RunAsyncActionOptions {
  refreshOnSuccess?: boolean;
  redirectTo?: string;
}

export type RunActionFn = (
  actionKey: string,
  label: string,
  work: () => Promise<boolean | { ok: boolean; redirectTo?: string }>,
  options?: RunAsyncActionOptions
) => Promise<void>;

/**
 * Hook padronizado da plataforma s2projetos.com.br (Regra 06):
 * - Aciona automaticamente a Tela Global de Processando (`AsyncActivityBus` + `NavigationFeedbackBar`);
 * - Garante presença visual mínima fluida (`MIN_PROCESSING_VISUAL_MS`) sem flicker de 1 frame;
 * - Mantém o estado ativo até a conclusão real de `router.refresh()` ou `router.push()` via `useTransition`.
 */
export function useAsyncAction() {
  const router = useRouter();
  const [isPendingTransition, startTransition] = useTransition();
  const [opState, setOpState] = useState<AsyncOperationState>(() => AsyncOperationState.idle());
  const pendingKeyRef = useRef<{ key: string; label: string } | null>(null);
  const activeBusTokenRef = useRef<string | null>(null);
  const transitionEnteredRef = useRef(false);

  function releaseBusToken() {
    if (activeBusTokenRef.current) {
      AsyncActivityBus.end(activeBusTokenRef.current);
      activeBusTokenRef.current = null;
    }
  }

  // Limpeza garantida ao desmontar o componente (ex.: após navegação concluída)
  useEffect(() => {
    return () => {
      releaseBusToken();
    };
  }, []);

  // Quando a transição RSC (`router.refresh` / `router.push`) inicia e conclui de fato, libera a tela de processando
  useEffect(() => {
    if (opState.phase !== "REFRESHING_VIEW") {
      transitionEnteredRef.current = false;
      return;
    }

    if (isPendingTransition) {
      transitionEnteredRef.current = true;
      return;
    }

    if (transitionEnteredRef.current) {
      transitionEnteredRef.current = false;
      pendingKeyRef.current = null;
      releaseBusToken();
      setOpState(AsyncOperationState.idle());
      return;
    }

    // Fallback seguro caso a transição conclua em 0 frames sem ativar isPendingTransition
    const fallbackTimer = window.setTimeout(() => {
      if (!transitionEnteredRef.current) {
        pendingKeyRef.current = null;
        releaseBusToken();
        setOpState(AsyncOperationState.idle());
      }
    }, 600);
    return () => window.clearTimeout(fallbackTimer);
  }, [isPendingTransition, opState.phase]);

  // Detector automático de operação demorada (> 2.5s) para exibir aviso tranquilizador ao usuário
  useEffect(() => {
    if (!opState.isBusy || opState.isLongRunning) return;
    const timer = window.setTimeout(() => {
      setOpState((prev) => prev.withLongRunningFlag());
    }, LONG_RUNNING_THRESHOLD_MS);
    return () => window.clearTimeout(timer);
  }, [opState]);

  async function runAction(
    actionKey: string,
    label: string,
    work: () => Promise<boolean | { ok: boolean; redirectTo?: string }>,
    options: RunAsyncActionOptions = {}
  ): Promise<void> {
    releaseBusToken();
    transitionEnteredRef.current = false;
    const busToken = AsyncActivityBus.begin(label);
    activeBusTokenRef.current = busToken;
    const startedAt = Date.now();

    pendingKeyRef.current = { key: actionKey, label };
    setOpState(AsyncOperationState.executing(actionKey, label));

    let succeeded = false;
    let dynamicRedirect = options.redirectTo;

    try {
      const result = await work();
      if (typeof result === "boolean") {
        succeeded = result;
      } else {
        succeeded = result.ok;
        if (result.redirectTo) {
          dynamicRedirect = result.redirectTo;
        }
      }
    } catch {
      succeeded = false;
    }

    const elapsed = Date.now() - startedAt;
    if (elapsed < MIN_PROCESSING_VISUAL_MS) {
      await new Promise<void>((resolve) =>
        window.setTimeout(resolve, MIN_PROCESSING_VISUAL_MS - elapsed)
      );
    }

    if (!succeeded) {
      pendingKeyRef.current = null;
      releaseBusToken();
      setOpState(AsyncOperationState.idle());
      return;
    }

    if (dynamicRedirect) {
      if (typeof window !== "undefined") {
        RouteTransitionBus.beginTo(
          dynamicRedirect,
          window.location.pathname,
          window.location.search,
          window.location.origin
        );
      }
      setOpState((prev) =>
        AsyncOperationState.refreshingView(actionKey, label, prev.isLongRunning)
      );
      startTransition(() => {
        router.push(dynamicRedirect!);
        router.refresh();
      });
      return;
    }

    if (options.refreshOnSuccess) {
      setOpState((prev) =>
        AsyncOperationState.refreshingView(actionKey, label, prev.isLongRunning)
      );
      startTransition(() => {
        router.refresh();
      });
      return;
    }

    pendingKeyRef.current = null;
    releaseBusToken();
    setOpState(AsyncOperationState.idle());
  }

  const isBusy = opState.isBusy || isPendingTransition;

  function isActionBusy(key: string): boolean {
    if (opState.isKeyBusy(key)) return true;
    if (isPendingTransition && pendingKeyRef.current?.key === key) return true;
    return false;
  }

  return {
    opState,
    isBusy,
    isActionBusy,
    runAction,
  };
}
