/**
 * Value Object OOP para Governança Granular de Preferências de Privacidade e Cookies (LGPD).
 *
 * Categorias alinhadas ao Guia Orientativo de Cookies e Dados Pessoais da ANPD:
 * 1. `essential` (Sempre ativo): segurança, sessão HttpOnly, CSRF e consulta de protocolos;
 * 2. `performance_stats` (Opcional): estatísticas anônimas de uso e Web Vitals (TTFB/LCP)
 *    para otimizar a velocidade e a experiência do sistema;
 * 3. `marketing_public` (Opcional): atribuição de campanhas UTM e ferramentas externas
 *    estritamente restritas às páginas públicas (jamais carregadas em /candidato ou /gestao).
 */

export const CONSENT_COOKIE_NAME = "s2_lgpd_consent";
export const UTM_COOKIE_NAME = "s2_utm_attr";
export const OPEN_PRIVACY_PREFS_EVENT = "s2:open-lgpd-preferences";

export type LgpdDecisionVerb =
  | "ACEITE_COMPLETO"
  | "PERSONALIZADO_ESTATISTICAS"
  | "APENAS_ESSENCIAIS"
  | "REVOGACAO_PREFERENCIAS";

export interface LgpdConsentSnapshot {
  readonly version: "v2";
  readonly decided: boolean;
  readonly essential: true;
  readonly performance_stats: boolean;
  readonly marketing_public: boolean;
  readonly updated_at_iso: string;
}

export function readFirstPartyCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const prefix = `${name}=`;
  const parts = document.cookie.split(";");
  for (const raw of parts) {
    const trimmed = raw.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return "";
}

export function writeFirstPartyCookie(
  name: string,
  value: string,
  maxAgeDays = 180
): void {
  if (typeof document === "undefined") return;
  const maxAge = maxAgeDays * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}

export class LgpdConsentPolicy {
  static undecidedDefault(): LgpdConsentSnapshot {
    return {
      version: "v2",
      decided: false,
      essential: true,
      performance_stats: false,
      marketing_public: false,
      updated_at_iso: "",
    };
  }

  static acceptAll(): LgpdConsentSnapshot {
    return {
      version: "v2",
      decided: true,
      essential: true,
      performance_stats: true,
      marketing_public: true,
      updated_at_iso: new Date().toISOString(),
    };
  }

  static essentialOnly(): LgpdConsentSnapshot {
    return {
      version: "v2",
      decided: true,
      essential: true,
      performance_stats: false,
      marketing_public: false,
      updated_at_iso: new Date().toISOString(),
    };
  }

  static custom(params: {
    performanceStats: boolean;
    marketingPublic: boolean;
  }): LgpdConsentSnapshot {
    return {
      version: "v2",
      decided: true,
      essential: true,
      performance_stats: Boolean(params.performanceStats),
      marketing_public: Boolean(params.marketingPublic),
      updated_at_iso: new Date().toISOString(),
    };
  }

  static readFromCookie(): LgpdConsentSnapshot {
    const raw = readFirstPartyCookie(CONSENT_COOKIE_NAME);
    if (!raw) {
      return LgpdConsentPolicy.undecidedDefault();
    }

    // Compatibilidade com valores anteriores ("granted" | "essential")
    if (raw === "granted") {
      return {
        version: "v2",
        decided: true,
        essential: true,
        performance_stats: true,
        marketing_public: true,
        updated_at_iso: "",
      };
    }
    if (raw === "essential") {
      return {
        version: "v2",
        decided: true,
        essential: true,
        performance_stats: false,
        marketing_public: false,
        updated_at_iso: "",
      };
    }

    try {
      const parsed = JSON.parse(raw) as Partial<LgpdConsentSnapshot>;
      if (typeof parsed === "object" && parsed !== null && parsed.decided === true) {
        return {
          version: "v2",
          decided: true,
          essential: true,
          performance_stats: Boolean(parsed.performance_stats),
          marketing_public: Boolean(parsed.marketing_public),
          updated_at_iso: typeof parsed.updated_at_iso === "string" ? parsed.updated_at_iso : "",
        };
      }
    } catch {
      // Cookie inválido volta para não decidido
    }

    return LgpdConsentPolicy.undecidedDefault();
  }

  static persistToCookie(snapshot: LgpdConsentSnapshot): void {
    const payload = JSON.stringify({
      version: "v2",
      decided: true,
      essential: true,
      performance_stats: snapshot.performance_stats,
      marketing_public: snapshot.marketing_public,
      updated_at_iso: snapshot.updated_at_iso || new Date().toISOString(),
    });
    writeFirstPartyCookie(CONSENT_COOKIE_NAME, payload, 180);
  }

  static classifyDecisionVerb(
    next: LgpdConsentSnapshot,
    hadPreviousOptIn: boolean
  ): LgpdDecisionVerb {
    if (hadPreviousOptIn && !next.performance_stats && !next.marketing_public) {
      return "REVOGACAO_PREFERENCIAS";
    }
    if (next.performance_stats && next.marketing_public) {
      return "ACEITE_COMPLETO";
    }
    if (next.performance_stats) {
      return "PERSONALIZADO_ESTATISTICAS";
    }
    return "APENAS_ESSENCIAIS";
  }
}
