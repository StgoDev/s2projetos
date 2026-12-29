/**
 * Adaptador OOP Server-Side (Next.js 15 App Router BFF) para encaminhamento efêmero
 * de cabeçalhos geográficos de borda e gestão do cookie regional `s2_geo_ctx` sob LGPD.
 */

import type { NextRequest, NextResponse } from "next/server";
import {
  CONSENT_COOKIE_NAME,
  GEO_CONTEXT_COOKIE_NAME,
  parseConsentCookieRaw,
  parseGeoContextCookieRaw,
} from "@/domain/marketing/LgpdConsentPolicy";

export interface GeoForwardResolution {
  readonly allowGeoTelemetry: boolean;
  readonly allowGeoCookie: boolean;
  readonly forwardHeaders: Record<string, string>;
}

export class MarketingGeoBffAdapter {
  static extractFromRequest(request: NextRequest): GeoForwardResolution {
    const rawConsent = request.cookies.get(CONSENT_COOKIE_NAME)?.value;
    const consent = parseConsentCookieRaw(rawConsent);

    const allowGeoTelemetry = Boolean(
      consent.decided && (consent.performance_stats || consent.marketing_public)
    );
    const allowGeoCookie = Boolean(consent.decided && consent.marketing_public);

    if (!allowGeoTelemetry) {
      return {
        allowGeoTelemetry: false,
        allowGeoCookie: false,
        forwardHeaders: {},
      };
    }

    const h = request.headers;
    const edgeCountry =
      h.get("cf-ipcountry") || h.get("x-vercel-ip-country") || "";
    const edgeUf =
      h.get("cf-region-code") ||
      h.get("cf-region") ||
      h.get("x-vercel-ip-country-region") ||
      h.get("x-geo-uf") ||
      "";
    const edgeCity =
      h.get("cf-ipcity") ||
      h.get("x-vercel-ip-city") ||
      h.get("x-geo-city") ||
      "";
    const clientIp =
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      h.get("x-real-ip")?.trim() ||
      "";

    const existingGeo = parseGeoContextCookieRaw(
      request.cookies.get(GEO_CONTEXT_COOKIE_NAME)?.value
    );

    const forwardHeaders: Record<string, string> = {
      "X-S2-Geo-Allowed": "1",
    };
    if (edgeCountry) forwardHeaders["X-S2-Edge-Country"] = edgeCountry;
    if (edgeUf) forwardHeaders["X-S2-Edge-UF"] = edgeUf;
    if (edgeCity) forwardHeaders["X-S2-Edge-City"] = edgeCity;
    if (clientIp) forwardHeaders["X-S2-Client-IP"] = clientIp;
    if (existingGeo.uf) forwardHeaders["X-S2-Cookie-UF"] = existingGeo.uf;

    return {
      allowGeoTelemetry,
      allowGeoCookie,
      forwardHeaders,
    };
  }

  static syncGeoCookieOnResponse(params: {
    response: NextResponse;
    allowGeoCookie: boolean;
    ufDetectada?: string;
    macroRegiao?: string;
  }): void {
    const { response, allowGeoCookie, ufDetectada, macroRegiao } = params;
    const ufClean = (ufDetectada || "").trim().toUpperCase();
    if (!allowGeoCookie || !/^[A-Z]{2}$/.test(ufClean)) {
      return;
    }

    response.cookies.set({
      name: GEO_CONTEXT_COOKIE_NAME,
      value: JSON.stringify({
        uf: ufClean,
        macro_regiao: (macroRegiao || "").trim().toUpperCase(),
      }),
      path: "/",
      maxAge: 30 * 24 * 60 * 60, // 30 dias
      sameSite: "lax",
      httpOnly: false,
    });
  }
}
