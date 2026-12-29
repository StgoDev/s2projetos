import type { Metadata } from "next";
import {
  DEFAULT_MARKETING_VITRINE,
  type MarketingGestaoPanorama,
} from "@/domain/marketing/MarketingTypes";
import { hasAnyStaffRole, requireStaffSession, staffBackendGet } from "@/lib/gestao-auth";
import GestaoMarketingClient from "./GestaoMarketingClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Marketing, Palco do Hero, Notícias e Tráfego",
  robots: { index: false, follow: false },
};

const EMPTY_PANORAMA: MarketingGestaoPanorama = {
  institucional: DEFAULT_MARKETING_VITRINE.institucional,
  ferramentas_trafego: DEFAULT_MARKETING_VITRINE.ferramentas_trafego,
  publicacoes: [],
  trafego_30d: {
    janela_dias: 30,
    visitas_vitrine: 0,
    cliques_hero: 0,
    leituras_noticias: 0,
    leituras_editais: 0,
    inicios_inscricao: 0,
    solicitacoes_b2g: 0,
    canais_origem: [],
    campanhas_utm: [],
    dispositivos: { mobile: 0, desktop: 0 },
  },
  solicitacoes_b2g: {
    contadores: { novas: 0, em_atendimento: 0, total: 0 },
    items: [],
  },
  certames_disponiveis: [],
};

export default async function GestaoMarketingPage() {
  const { session, token } = await requireStaffSession([
    "MARKETING_COMUNICACAO",
    "GESTOR_EDITAL",
    "HOMOLOGADOR",
    "AUDITOR_CONTROLE_INTERNO",
  ]);
  const canEdit = hasAnyStaffRole(session.operador.roles, [
    "MARKETING_COMUNICACAO",
    "GESTOR_EDITAL",
    "HOMOLOGADOR",
  ]);
  const panorama = await staffBackendGet<MarketingGestaoPanorama>("marketing/", token);

  return (
    <section aria-labelledby="gestao-mkt-heading">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">
          Módulo Administrativo 07 • Comunicação Institucional &amp; Aquisição
        </span>
        <h1 id="gestao-mkt-heading" className="section-title">
          Marketing, Palco Editorial do Hero, Notícias &amp; Tráfego
        </h1>
        <p className="section-lead">
          Controle em tempo real dos destaques e notícias exibidos no topo da Home, informações
          oficiais da empresa, funil de tráfego com ferramentas de mercado (LGPD) e atendimento a
          órgãos públicos.
        </p>
      </div>

      <GestaoMarketingClient
        initialPanorama={panorama || EMPTY_PANORAMA}
        canEdit={canEdit}
      />
    </section>
  );
}
