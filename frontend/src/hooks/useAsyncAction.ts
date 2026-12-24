"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  AsyncOperationState,
  LONG_RUNNING_THRESHOLD_MS,
} from "@/domain/ui/AsyncFeedbackTracker";

export interface RunAsyncActionOptions {
  refreshOnSuccess?: boolean;
  redirectTo?: string;
}

/**
 * Hook padronizado da plataforma s2projetos.com.br (Regra 06):
 * Mantém o feedback visual ativo desde o clique inicial no botão, passando pela requisição
 * ao backend Python, até a conclusão real de `router.refresh()` ou `router.push()` via `useTransition`.
 */
export function useAsyncAction() {
  const router = useRouter();
  const [isPendingTransition, startTransition] = useTransition();
  const [opState, setOpState] = useState<AsyncOperationState>(() => AsyncOperationState.idle());
  const pendingKeyRef = useRef<{ key: string; label: string } | null>(null);

  // Quando a transição RSC (`router.refresh` / `router.push`) conclui, limpa automaticamente o estado
  useEffect(() => {
    if (!isPendingTransition && opState.phase === "REFRESHING_VIEW") {
      pendingKeyRef.current = null;
      setOpState(AsyncOperationState.idle());
    }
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

    if (!succeeded) {
      pendingKeyRef.current = null;
      setOpState(AsyncOperationState.idle());
      return;
    }

    if (dynamicRedirect) {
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
