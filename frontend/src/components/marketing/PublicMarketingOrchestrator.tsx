"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { Suspense, useEffect, useState } from "react";
import type { MarketingFerramentasTrafego } from "@/domain/marketing/MarketingTypes";

const CONSENT_COOKIE_NAME = "s2_lgpd_consent";
const UTM_COOKIE_NAME = "s2_utm_attr";
export const OPEN_PRIVACY_PREFS_EVENT = "s2:open-lgpd-preferences";

type ConsentChoice = "granted" | "essential" | null;

export interface StoredUtmAttribution {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
}

function readCookieValue(name: string): string {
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

function writeFirstPartyCookie(name: string, value: string, maxAgeDays = 30): void {
  if (typeof document === "undefined") return;
  const maxAge = maxAgeDays * 24 * 60 * 60;
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}

export function readStoredUtmAttribution(): StoredUtmAttribution {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    const urlSource = (sp.get("utm_source") || "").trim();
    const urlMedium = (sp.get("utm_medium") || "").trim();
    const urlCampaign = (sp.get("utm_campaign") || "").trim();
    if (urlSource || urlCampaign) {
      return {
        utm_source: urlSource || "direto",
        utm_medium: urlMedium || "organico",
        utm_campaign: urlCampaign || "institucional",
      };
    }
  }

  const rawCookie = readCookieValue(UTM_COOKIE_NAME);
  if (rawCookie) {
    try {
      const parsed = JSON.parse(rawCookie) as Partial<StoredUtmAttribution>;
      return {
        utm_source: parsed.utm_source || "direto",
        utm_medium: parsed.utm_medium || "organico",
        utm_campaign: parsed.utm_campaign || "institucional",
      };
    } catch {
      // Ignora cookie malformado
    }
  }

  return {
    utm_source: "direto",
    utm_medium: "organico",
    utm_campaign: "institucional",
  };
}

function isProtectedNonMarketingRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/candidato") ||
    pathname.startsWith("/gestao") ||
    pathname.startsWith("/banca") ||
    pathname.startsWith("/orgao") ||
    pathname.startsWith("/auditoria")
  );
}

function FirstPartyTrafficCapture() {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();

  useEffect(() => {
    if (isProtectedNonMarketingRoute(pathname)) {
      return;
    }

    const src = (searchParams.get("utm_source") || "").trim();
    const med = (searchParams.get("utm_medium") || "").trim();
    const cmp = (searchParams.get("utm_campaign") || "").trim();
    if (src || med || cmp) {
      writeFirstPartyCookie(
        UTM_COOKIE_NAME,
        JSON.stringify({
          utm_source: src || "direto",
          utm_medium: med || "organico",
          utm_campaign: cmp || "institucional",
        }),
        14
      );
    }

    let tipoEvento = "";
    let slugRef = "";
    if (pathname === "/") {
      tipoEvento = "VISITA_VITRINE";
      slugRef = "home";
    } else if (pathname.startsWith("/noticias/") && pathname.length > "/noticias/".length) {
      tipoEvento = "LEITURA_NOTICIA";
      slugRef = pathname.replace("/noticias/", "");
    } else if (pathname.startsWith("/editais/") && pathname.length > "/editais/".length) {
      tipoEvento = "LEITURA_EDITAL";
      slugRef = pathname.replace("/editais/", "");
    }

    if (!tipoEvento) return;

    const attr = readStoredUtmAttribution();
    const isMobile = window.matchMedia("(max-width: 768px)").matches;

    void fetch("/api/marketing/evento", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tipo_evento: tipoEvento,
        utm_source: attr.utm_source,
        utm_medium: attr.utm_medium,
        utm_campaign: attr.utm_campaign,
        dispositivo: isMobile ? "mobile" : "desktop",
        slug_referencia: slugRef,
      }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname, searchParams]);

  return null;
}

interface PublicMarketingOrchestratorProps {
  ferramentas: MarketingFerramentasTrafego;
}

/**
 * Orquestrador Público de Tráfego e Ferramentas de Mercado (Google Consent Mode v2 & LGPD):
 * - Isolamento arquitetural estrito (Regra 01): retorna `null` em `/candidato/*` e `/gestao/*`,
 *   garantindo que nenhum script externo jamais seja carregado em áreas com CPF ou dados sensíveis.
 * - Nas rotas públicas (`/`, `/noticias`, `/editais`), gerencia Consent Mode v2 e carrega
 *   GTM, GA4, Google Ads, Meta Pixel, LinkedIn Insight e Clarity somente após consentimento ativo.
 */
export default function PublicMarketingOrchestrator({
  ferramentas,
}: PublicMarketingOrchestratorProps) {
  const pathname = usePathname() || "/";
  const [consent, setConsent] = useState<ConsentChoice>("essential");
  const [hydrated, setHydrated] = useState(false);
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    const saved = readCookieValue(CONSENT_COOKIE_NAME);
    if (saved === "granted" || saved === "essential") {
      setConsent(saved);
      setShowBanner(false);
    } else {
      setConsent(null);
      setShowBanner(
        Boolean(ferramentas.banner_consentimento_ativo && ferramentas.possui_tags_ativas)
      );
    }
    setHydrated(true);

    function handleOpenPreferences() {
      setShowBanner(true);
    }
    window.addEventListener(OPEN_PRIVACY_PREFS_EVENT, handleOpenPreferences);
    return () => {
      window.removeEventListener(OPEN_PRIVACY_PREFS_EVENT, handleOpenPreferences);
    };
  }, [ferramentas.banner_consentimento_ativo, ferramentas.possui_tags_ativas]);

  // Blindagem LGPD Regra 01: bloqueio absoluto em áreas autenticadas / candidato / gestão
  if (isProtectedNonMarketingRoute(pathname)) {
    return null;
  }

  function applyChoice(nextChoice: "granted" | "essential") {
    writeFirstPartyCookie(CONSENT_COOKIE_NAME, nextChoice, 180);
    setConsent(nextChoice);
    setShowBanner(false);
  }

  const marketingAllowed = hydrated && consent === "granted";
  const gtagPrimaryId =
    ferramentas.ga4_measurement_id || ferramentas.google_ads_id || "";

  return (
    <>
      <Suspense fallback={null}>
        <FirstPartyTrafficCapture />
      </Suspense>

      {/* Google Consent Mode v2 Base (sempre inicia negado por padrão — Privacy by Default) */}
      {ferramentas.possui_tags_ativas ? (
        <Script id="s2-consent-mode-v2" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('consent', 'default', {
              'ad_storage': '${marketingAllowed ? "granted" : "denied"}',
              'ad_user_data': '${marketingAllowed ? "granted" : "denied"}',
              'ad_personalization': '${marketingAllowed ? "granted" : "denied"}',
              'analytics_storage': '${marketingAllowed ? "granted" : "denied"}'
            });
          `}
        </Script>
      ) : null}

      {/* Google Tag Manager (GTM) */}
      {marketingAllowed && ferramentas.gtm_container_id ? (
        <Script id="s2-gtm-loader" strategy="afterInteractive">
          {`
            (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
            new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
            j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
            'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
            })(window,document,'script','dataLayer','${ferramentas.gtm_container_id}');
          `}
        </Script>
      ) : null}

      {/* Google Analytics 4 (GA4) / Google Ads */}
      {marketingAllowed && gtagPrimaryId ? (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(
              gtagPrimaryId
            )}`}
            strategy="afterInteractive"
          />
          <Script id="s2-ga4-gads-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              ${
                ferramentas.ga4_measurement_id
                  ? `gtag('config', '${ferramentas.ga4_measurement_id}', { anonymize_ip: true });`
                  : ""
              }
              ${
                ferramentas.google_ads_id
                  ? `gtag('config', '${ferramentas.google_ads_id}');`
                  : ""
              }
            `}
          </Script>
        </>
      ) : null}

      {/* Meta Pixel (Instagram / Facebook Campanhas Regionais) */}
      {marketingAllowed && ferramentas.meta_pixel_id ? (
        <Script id="s2-meta-pixel" strategy="afterInteractive">
          {`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${ferramentas.meta_pixel_id}');
            fbq('track', 'PageView');
          `}
        </Script>
      ) : null}

      {/* LinkedIn Insight Tag (Posicionamento B2G Órgãos Públicos) */}
      {marketingAllowed && ferramentas.linkedin_partner_id ? (
        <Script id="s2-linkedin-insight" strategy="afterInteractive">
          {`
            _linkedin_partner_id = "${ferramentas.linkedin_partner_id}";
            window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
            window._linkedin_data_partner_ids.push(_linkedin_partner_id);
            (function(l) {
            if (!l){window.lintrk = function(a,b){window.lintrk.q.push([a,b])};
            window.lintrk.q=[]}
            var s = document.getElementsByTagName("script")[0];
            var b = document.createElement("script");
            b.type = "text/javascript";b.async = true;
            b.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
            s.parentNode.insertBefore(b, s);})(window.lintrk);
          `}
        </Script>
      ) : null}

      {/* Microsoft Clarity (UX & Mapas de Calor restrito exclusivamente à vitrine pública) */}
      {marketingAllowed && ferramentas.clarity_project_id ? (
        <Script id="s2-clarity-public" strategy="afterInteractive">
          {`
            (function(c,l,a,r,i,t,y){
              c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
              t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
              y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "${ferramentas.clarity_project_id}");
          `}
        </Script>
      ) : null}

      {/* Barra Discreta de Preferências de Cookies e Privacidade (LGPD) */}
      {hydrated && showBanner ? (
        <div
          role="region"
          aria-label="Preferências de privacidade e cookies LGPD"
          style={{
            position: "fixed",
            bottom: "1rem",
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(860px, calc(100% - 2rem))",
            zIndex: 10020,
            backgroundColor: "var(--surface)",
            color: "var(--text)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            boxShadow: "var(--shadow-md)",
            padding: "0.95rem 1.15rem",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.85rem",
          }}
        >
          <div style={{ flex: "1 1 380px", fontSize: "0.85rem" }}>
            <strong style={{ color: "var(--navy-900)" }}>
              Transparência e Privacidade de Dados (LGPD):
            </strong>{" "}
            Utilizamos cookies essenciais para segurança e sessão, e métricas opcionais apenas nas
            páginas públicas para aprimorar a divulgação de editais (nunca na Área do Candidato).
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <button
              type="button"
              className="btn-outline-brand"
              style={{ fontSize: "0.82rem", padding: "0.38rem 0.75rem" }}
              onClick={() => applyChoice("essential")}
            >
              Apenas Essenciais
            </button>
            <button
              type="button"
              className="btn-solid-brand"
              style={{ fontSize: "0.82rem", padding: "0.38rem 0.85rem" }}
              onClick={() => applyChoice("granted")}
            >
              Aceitar Métricas Públicas
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
