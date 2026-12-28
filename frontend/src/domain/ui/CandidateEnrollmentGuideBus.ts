/**
 * Barramento Orientado a Objetos (Observer / SOLID DIP) para coordenar
 * a seleção de edital por visitantes não autenticados em `/candidato`,
 * reabrindo a Notificação Suspensa de Ajuda (`SystemNotice.help`) mesmo
 * quando o usuário já se encontra na mesma URL `?inscrever=...`.
 */

export interface EnrollmentSelectionPayload {
  readonly slug: string;
  readonly editalLabel: string;
}

type EnrollmentGuideListener = (payload: EnrollmentSelectionPayload) => void;

export class CandidateEnrollmentGuideBus {
  private static readonly listeners = new Set<EnrollmentGuideListener>();

  public static subscribe(listener: EnrollmentGuideListener): () => void {
    CandidateEnrollmentGuideBus.listeners.add(listener);
    return () => {
      CandidateEnrollmentGuideBus.listeners.delete(listener);
    };
  }

  public static requestGuidedEnrollment(payload: EnrollmentSelectionPayload): void {
    for (const listener of CandidateEnrollmentGuideBus.listeners) {
      listener(payload);
    }
  }
}
