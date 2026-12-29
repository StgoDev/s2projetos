"use client";

import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { Suspense, useEffect, useState } from "react";
import LgpdConsentCenter from "@/components/marketing/LgpdConsentCenter";
import {
  LgpdConsentPolicy,
  OPEN_PRIVACY_PREFS_EVENT,
  UTM_COOKIE_NAME,
  readFirstPartyCookie,
  writeFirstPartyCookie,
  type LgpdConsentSnapshot,
} from "@/domain/marketing/LgpdConsentPolicy";
import type { MarketingFerramentasTrafego } from "@/domain/marketing/MarketingTypes";
import { WebPerformanceCollector } from "@/domain/marketing/WebPerformanceCollector";

export { OPEN_PRIVACY_PREFS_EVENT };

export interface StoredUtmAttribution {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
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

  const rawCookie = readFirstPartyCookie(UTM_COOKIE_NAME);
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

interface TrafficCaptureProps {
  allowPerformanceStats: boolean;
  allowMarketingPublic: boolean;
}

function FirstPartyTrafficAndPerformanceCapture({
  allowPerformanceStats,
  allowMarketingPublic,
}: TrafficCaptureProps) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();

  useEffect(() => {
    if (isProtectedNonMarketingRoute(pathname)) {
      return;
    }

    if (allowMarketingPublic) {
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
    }

    if (!allowPerformanceStats && !allowMarketingPublic) {
      return;
    }

    let tipoEvento = "";
    let slugRef = "";
    const isDetailPage =
      (pathname.startsWith("/noticias/") && pathname.length > "/noticias/".length) ||
      (pathname.startsWith("/editais/") && pathname.length > "/editais/".length);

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

    const attr = allowMarketingPublic
      ? readStoredUtmAttribution()
      : { utm_source: "direto", utm_medium: "organico", utm_campaign: "institucional" };
    const isMobile = window.matchMedia("(max-width: 768px)").matches;

    if (tipoEvento) {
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
    }

    // Coleta RUM de performance (TTFB / LCP / Dispositivo / Rede / Turno BRT) sob consentimento
    const cleanupPerf = allowPerformanceStats
      ? WebPerformanceCollector.scheduleMeasurement(pathname)
      : () => {};

    // Pulso anônimo de leitura engajada (30s) em páginas de edital ou notícia
    let engagedTimer: number | null = null;
    if (allowPerformanceStats && isDetailPage) {
      engagedTimer = window.setTimeout(() => {
        if (document.visibilityState === "visible") {
          void fetch("/api/marketing/evento", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tipo_evento: "LEITURA_ENGAJADA_30S",
              utm_source: attr.utm_source,
              utm_medium: attr.utm_medium,
              utm_campaign: attr.utm_campaign,
              dispositivo: isMobile ? "mobile" : "desktop",
              slug_referencia: slugRef,
            }),
            keepalive: true,
          }).catch(() => {});
        }
      }, 30000);
    }

    return () => {
      cleanupPerf();
      if (engagedTimer !== null) {
        window.clearTimeout(engagedTimer);
      }
    };
  }, [pathname, searchParams, allowPerformanceStats, allowMarketingPublic]);

  return null;
}

interface PublicScriptsGateProps {
  pathname: string;
  hydrated: boolean;
  consent: LgpdConsentSnapshot;
  ferramentas: MarketingFerramentasTrafego;
}

function PublicMarketingScriptsGate({
  pathname,
  hydrated,
  consent,
  ferramentas,
}: PublicScriptsGateProps) {
  // Blindagem LGPD Regra 01: bloqueio absoluto de scripts e telemetria em áreas autenticadas
  if (isProtectedNonMarketingRoute(pathname)) {
    return null;
  }

  const statsAllowed = hydrated && consent.decided && consent.performance_stats;
  const marketingAllowed = hydrated && consent.decided && consent.marketing_public;
  const gtagPrimaryId =
    ferramentas.ga4_measurement_id || ferramentas.google_ads_id || "";

  return (
    <>
      <Suspense fallback={null}>
        <FirstPartyTrafficAndPerformanceCapture
          allowPerformanceStats={statsAllowed}
          allowMarketingPublic={marketingAllowed}
        />
      </Suspense>

      {/* Google Consent Mode v2 Granular (Privacy by Default) */}
      {ferramentas.possui_tags_ativas ? (
        <Script id="s2-consent-mode-v2" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('consent', 'default', {
              'ad_storage': '${marketingAllowed ? "granted" : "denied"}',
              'ad_user_data': '${marketingAllowed ? "granted" : "denied"}',
              'ad_personalization': '${marketingAllowed ? "granted" : "denied"}',
              'analytics_storage': '${statsAllowed ? "granted" : "denied"}'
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

      {/* Google Analytics 4 (GA4 sob Estatísticas) / Google Ads (sob Marketing) */}
      {(statsAllowed && ferramentas.ga4_measurement_id) ||
      (marketingAllowed && ferramentas.google_ads_id) ? (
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
                statsAllowed && ferramentas.ga4_measurement_id
                  ? `gtag('config', '${ferramentas.ga4_measurement_id}', { anonymize_ip: true });`
                  : ""
              }
              ${
                marketingAllowed && ferramentas.google_ads_id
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
      {statsAllowed && ferramentas.clarity_project_id ? (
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
    </>
  );
}

interface PublicMarketingOrchestratorProps {
  ferramentas: MarketingFerramentasTrafego;
}

export default function PublicMarketingOrchestrator({
  ferramentas,
}: PublicMarketingOrchestratorProps) {
  const pathname = usePathname() || "/";
  const [consent, setConsent] = useState<LgpdConsentSnapshot>(() =>
    LgpdConsentPolicy.undecidedDefault()
  );
  const [hydrated, setHydrated] = useState(false);
  const [prefsModalOpen, setPrefsModalOpen] = useState(false);

  useEffect(() => {
    setConsent(LgpdConsentPolicy.readFromCookie());
    setHydrated(true);

    function handleOpenPreferences() {
      setPrefsModalOpen(true);
    }
    window.addEventListener(OPEN_PRIVACY_PREFS_EVENT, handleOpenPreferences);
    return () => {
      window.removeEventListener(OPEN_PRIVACY_PREFS_EVENT, handleOpenPreferences);
    };
  }, []);

  function handleSaveConsent(nextSnapshot: LgpdConsentSnapshot) {
    const hadPrevOptIn =
      consent.decided && (consent.performance_stats || consent.marketing_public);
    const verb = LgpdConsentPolicy.classifyDecisionVerb(nextSnapshot, hadPrevOptIn);

    LgpdConsentPolicy.persistToCookie(nextSnapshot);
    setConsent(nextSnapshot);
    setPrefsModalOpen(false);

    // Contabiliza de forma 100% anônima a decisão de governança LGPD
    void fetch("/api/marketing/consentimento", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decisao: verb }),
      keepalive: true,
    }).catch(() => {});
  }

  const isProtected = isProtectedNonMarketingRoute(pathname);

  return (
    <>
      <LgpdConsentCenter
        hydrated={hydrated}
        bannerAtivo={ferramentas.banner_consentimento_ativo}
        isProtectedRoute={isProtected}
        consent={consent}
        modalOpen={prefsModalOpen}
        onOpenModal={() => setPrefsModalOpen(true)}
        onCloseModal={() => setPrefsModalOpen(false)}
        onSaveConsent={handleSaveConsent}
      />

      <PublicMarketingScriptsGate
        pathname={pathname}
        hydrated={hydrated}
        consent={consent}
        ferramentas={ferramentas}
      />
    </>
  );
}
