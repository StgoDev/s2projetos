"use client";

import InlineSpinner from "./InlineSpinner";
import type { AsyncOperationState } from "@/domain/ui/AsyncFeedbackTracker";

interface ProcessingNoticeBarProps {
  state: AsyncOperationState;
}

/**
 * Faixa acessível (`role="status"`, `aria-live="polite"`) que informa em tempo real
 * o que o backend Python e o Next.js estão executando quando uma ação está ativa.
 */
export default function ProcessingNoticeBar({ state }: ProcessingNoticeBarProps) {
  if (!state.isBusy) {
    return null;
  }

  return (
    <div className="processing-notice-bar" role="status" aria-live="polite">
      <InlineSpinner size={17} />
      <span>{state.bannerNotice}</span>
    </div>
  );
}
