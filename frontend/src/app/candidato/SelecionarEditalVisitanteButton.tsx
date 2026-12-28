"use client";

import { CandidateEnrollmentGuideBus } from "@/domain/ui/CandidateEnrollmentGuideBus";
import { TransientUrlParamsCleaner } from "@/domain/ui/SystemNotice";

interface SelecionarEditalVisitanteButtonProps {
  slug: string;
  editalLabel: string;
}

/**
 * Gatilho cliente assíncrono (Zero Reload) para o card de editais abertos em `/candidato`.
 * Ao selecionar um edital para inscrição, limpa resíduos de consultas anteriores (`protocolo`,
 * `novo_protocolo`) da URL (Regra 07 §3) e abre exclusivamente a Notificação Suspensa de Ajuda.
 */
export default function SelecionarEditalVisitanteButton({
  slug,
  editalLabel,
}: SelecionarEditalVisitanteButtonProps) {
  function handleClick() {
    TransientUrlParamsCleaner.setAndClean({
      set: { inscrever: slug },
      remove: ["protocolo", "novo_protocolo"],
    });
    CandidateEnrollmentGuideBus.requestGuidedEnrollment({
      slug,
      editalLabel,
    });
  }

  return (
    <button
      type="button"
      className="btn-solid-brand"
      style={{ cursor: "pointer" }}
      onClick={handleClick}
    >
      Cadastrar / Entrar para se Inscrever
    </button>
  );
}
