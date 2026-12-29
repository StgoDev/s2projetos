"use client";

import { useEffect, useLayoutEffect } from "react";
import { AsyncActivityBus } from "@/domain/ui/AsyncFeedbackTracker";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface SuspenseActivityBeaconProps {
  label?: string;
}

/**
 * Mantém a animação global (`NavigationFeedbackBar`: barra `#7f1d1d` + `.center-nav-spinner`)
 * continuamente ativa durante todo o ciclo de streaming SSR de qualquer `loading.tsx`,
 * evitando que a atualização precoce de `usePathname()` desligue o indicador antes da API Python responder.
 */
export default function SuspenseActivityBeacon({
  label = "Carregando dados no servidor...",
}: SuspenseActivityBeaconProps) {
  useIsomorphicLayoutEffect(() => {
    const token = AsyncActivityBus.begin(label);
    return () => {
      AsyncActivityBus.end(token);
    };
  }, [label]);

  return null;
}
