"use client";

import { OPEN_PRIVACY_PREFS_EVENT } from "@/components/marketing/PublicMarketingOrchestrator";

export default function FooterPrivacyButton() {
  return (
    <button
      type="button"
      onClick={() => {
        window.dispatchEvent(new CustomEvent(OPEN_PRIVACY_PREFS_EVENT));
      }}
      style={{
        background: "none",
        border: "none",
        padding: 0,
        color: "#cbd5e1",
        textDecoration: "underline",
        fontSize: "0.88rem",
        cursor: "pointer",
      }}
    >
      Preferências de Privacidade e Cookies (LGPD)
    </button>
  );
}
