"use client";

import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ClearableInput from "@/components/ClearableInput";
import ResponsiveTable from "@/components/ResponsiveTable";
import type {
  MarketingEstatisticasPerformancePanelData,
  MarketingFerramentasTrafego,
  MarketingGeolocationSummary,
  MarketingOptimizationRecommendation,
  MarketingTrafficSummary,
} from "@/domain/marketing/MarketingTypes";

export type AnalyticsSubTabKey =
  | "DIAGNOSTICO_LGPD"
  | "VELOCIDADE_WEB_VITALS"
  | "PERFIL_HORARIOS"
  | "GEOLOCALIZACAO_POLOS"
  | "FUNIL_UTM"
  | "CONFIG_LGPD_TAGS";

interface SubTabDescriptor {
  readonly key: AnalyticsSubTabKey;
  readonly title: string;
  readonly kpiSummary: string;
}

interface MarketingAnalyticsPerformancePanelProps {
  initialPanel: MarketingEstatisticasPerformancePanelData | undefined;
  fallbackTrafego30d: MarketingTrafficSummary;
  ferramentas: MarketingFerramentasTrafego;
  canEdit: boolean;
  isBusy: boolean;
  isActionBusy: (key: string) => boolean;
  onChangeFerramentas: (
    updater: (prev: MarketingFerramentasTrafego) => MarketingFerramentasTrafego
  ) => void;
  onSalvarFerramentas: (e: FormEvent) => Promise<void>;
  onTrocarJanelaDias: (dias: number) => Promise<void>;
}

function buildFallbackPanel(
  trafego: MarketingTrafficSummary
): MarketingEstatisticasPerformancePanelData {
  const totalDisp = trafego.dispositivos.mobile + trafego.dispositivos.desktop;
  const mobilePct =
    totalDisp > 0
      ? Math.round((trafego.dispositivos.mobile / totalDisp) * 1000) / 10
      : 0;

  return {
    janela_dias: trafego.janela_dias || 30,
    consentimento_lgpd: {
      aceite_completo: 0,
      personalizado_estatisticas: 0,
      apenas_essenciais: 0,
      revogacoes_ou_alteracoes: 0,
      total_decisoes: 0,
      taxa_adesao_estatisticas_pct: 0,
    },
    perfil_usuarios: {
      dispositivos: {
        mobile: trafego.dispositivos.mobile,
        tablet: 0,
        desktop: trafego.dispositivos.desktop,
        total: totalDisp,
        mobile_pct: mobilePct,
      },
      conexoes: {
        rapida_wifi_4g: 0,
        movel_lenta_3g_2g: 0,
        nao_informada: 0,
        movel_lenta_pct: 0,
      },
      horarios_pico_brt: [],
      turno_lider: "Sem dados no período",
      paginas_mais_acessadas: [],
    },
    performance_sistema: {
      total_amostras: 0,
      avg_ttfb_ms: 0,
      avg_lcp_ms: 0,
      avg_dom_interactive_ms: 0,
      indice_rapidez_pct: 100,
      status_geral: "EXCELENTE",
      por_rota: [],
    },
    funil_jornada: trafego,
    recomendacoes_otimizacao: [],
  };
}

function badgeClassForSaude(status: string): string {
  if (status === "EXCELENTE" || status === "OK") return "badge-status";
  return "badge-warn";
}

function labelDispositivo(raw: string): string {
  if (raw === "mobile") return "Celular";
  if (raw === "tablet") return "Tablet";
  return "Computador";
}

const DEFAULT_GEO_SUMMARY: MarketingGeolocationSummary = {
  k_anonimato_minimo: 5,
  total_eventos_geograficos: 0,
  ufs_alcancadas_count: 0,
  uf_lider: "Sem UF identificada",
  macro_regiao_lider: "Sem dados no período",
  uf_maior_interesse_certame: "—",
  por_uf_origem: [],
  cidades_polo: [],
  afinidade_por_uf_certame: [],
  campanhas_por_uf: [],
};

function resolveShortcutForRecommendation(
  rec: MarketingOptimizationRecommendation
): { targetTab: AnalyticsSubTabKey; buttonLabel: string } | null {
  const areaLower = (rec.area || "").toLowerCase();
  if (areaLower.includes("geolocalização") || areaLower.includes("direcionamento")) {
    return {
      targetTab: "GEOLOCALIZACAO_POLOS",
      buttonLabel: "Abrir Geolocalização & Polos →",
    };
  }
  if (areaLower.includes("velocidade") || areaLower.includes("vitals")) {
    return {
      targetTab: "VELOCIDADE_WEB_VITALS",
      buttonLabel: "Analisar Velocidade por Página →",
    };
  }
  if (
    areaLower.includes("mobile") ||
    areaLower.includes("conectividade") ||
    areaLower.includes("horário") ||
    areaLower.includes("pico")
  ) {
    return {
      targetTab: "PERFIL_HORARIOS",
      buttonLabel: "Ver Perfil & Horários de Pico →",
    };
  }
  if (areaLower.includes("conversão") || areaLower.includes("funil")) {
    return {
      targetTab: "FUNIL_UTM",
      buttonLabel: "Abrir Funil & Campanhas UTM →",
    };
  }
  return null;
}

export default function MarketingAnalyticsPerformancePanel({
  initialPanel,
  fallbackTrafego30d,
  ferramentas,
  canEdit,
  isBusy,
  isActionBusy,
  onChangeFerramentas,
  onSalvarFerramentas,
  onTrocarJanelaDias,
}: MarketingAnalyticsPerformancePanelProps) {
  const [activeSubTab, setActiveSubTab] =
    useState<AnalyticsSubTabKey>("DIAGNOSTICO_LGPD");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const panel = initialPanel || buildFallbackPanel(fallbackTrafego30d);
  const {
    janela_dias: janelaDias,
    consentimento_lgpd: lgpd,
    perfil_usuarios: perfil,
    performance_sistema: perf,
    funil_jornada: funil,
    recomendacoes_otimizacao: recomendacoes,
  } = panel;
  const geo = panel.geolocalizacao || DEFAULT_GEO_SUMMARY;

  const subTabs: ReadonlyArray<SubTabDescriptor> = [
    {
      key: "DIAGNOSTICO_LGPD",
      title: "1. Diagnóstico & Adesão LGPD",
      kpiSummary:
        lgpd.total_decisoes > 0
          ? `${lgpd.taxa_adesao_estatisticas_pct}% adesão • ${lgpd.total_decisoes} escolhas`
          : `${recomendacoes.length} diagnóstico(s) ativo(s)`,
    },
    {
      key: "VELOCIDADE_WEB_VITALS",
      title: "2. Velocidade & Web Vitals",
      kpiSummary:
        perf.total_amostras > 0
          ? `LCP ${perf.avg_lcp_ms} ms • ${perf.indice_rapidez_pct}% rápidos`
          : "Saúde: Excelente (aguardando amostras)",
    },
    {
      key: "PERFIL_HORARIOS",
      title: "3. Perfil & Horários de Pico",
      kpiSummary:
        perfil.dispositivos.total > 0
          ? `${perfil.dispositivos.mobile_pct}% celular • ${perfil.dispositivos.total} acessos`
          : "Dispositivos, Redes & Turnos BRT",
    },
    {
      key: "GEOLOCALIZACAO_POLOS",
      title: "4. Geolocalização & Polos",
      kpiSummary:
        geo.ufs_alcancadas_count > 0
          ? `Líder: ${geo.uf_lider} • ${geo.ufs_alcancadas_count} UF(s)`
          : "Estados (UF), Cidades & Região",
    },
    {
      key: "FUNIL_UTM",
      title: "5. Funil & Campanhas UTM",
      kpiSummary: `${funil.visitas_vitrine} visitas • ${funil.leituras_editais} editais`,
    },
    {
      key: "CONFIG_LGPD_TAGS",
      title: "6. Configurar LGPD & Tags",
      kpiSummary: ferramentas.banner_consentimento_ativo
        ? "● Aviso LGPD Ativo"
        : "⊘ Aviso LGPD Oculto",
    },
  ];

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") {
      nextIdx = (index + 1) % subTabs.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (index - 1 + subTabs.length) % subTabs.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = subTabs.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setActiveSubTab(subTabs[nextIdx].key);
      tabRefs.current[nextIdx]?.focus({ preventScroll: true });
    }
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {/* CABEÇALHO FIXO DE CONTEXTO: Período (7 / 30 / 90 dias) + Mapa de 5 Sub-Abas */}
      <div className="card" style={{ marginBottom: 0 }}>
        <div className="edital-card-header" style={{ marginBottom: "0.95rem" }}>
          <div>
            <h2 style={{ margin: 0 }}>
              Preferências LGPD, Perfil de Usuários &amp; Performance do Sistema
            </h2>
            <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
              Navegue pelas 6 dimensões abaixo para analisar adesão LGPD, velocidade real, perfil
              de acesso, geolocalização regional para campanhas, funil UTM e configurações.
            </p>
          </div>

          {activeSubTab !== "CONFIG_LGPD_TAGS" ? (
            <div
              role="group"
              aria-label="Selecionar período de análise"
              style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}
            >
              {[7, 30, 90].map((d) => (
                <AsyncActionButton
                  key={d}
                  type="button"
                  className={janelaDias === d ? "btn-solid-brand" : "btn-outline-brand"}
                  style={{ fontSize: "0.8rem", padding: "0.35rem 0.72rem" }}
                  anyBusy={isBusy}
                  loading={isActionBusy(`mkt-stats-dias-${d}`)}
                  loadingLabel="Carregando..."
                  onClick={() => {
                    void onTrocarJanelaDias(d);
                  }}
                >
                  Últimos {d} dias
                </AsyncActionButton>
              ))}
            </div>
          ) : (
            <span className="badge-status">Configuração Global da Vitrine</span>
          )}
        </div>

        {/* Barra de Navegação por Sub-Abas Analíticas com Mini-Indicadores */}
        <div
          role="tablist"
          aria-label="Sub-abas de análise de privacidade, usuários e performance"
          className="analytics-subtabs-grid"
        >
          {subTabs.map((tab, idx) => {
            const isActive = activeSubTab === tab.key;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`analytics-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`analytics-panel-${tab.key}`}
                tabIndex={isActive ? 0 : -1}
                className={
                  isActive
                    ? "analytics-subtab-btn analytics-subtab-btn-active"
                    : "analytics-subtab-btn"
                }
                onClick={() => setActiveSubTab(tab.key)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
              >
                <span className="analytics-subtab-title">{tab.title}</span>
                <span className="analytics-subtab-kpi">{tab.kpiSummary}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-ABA 1: Diagnóstico Automático & Adesão às Preferências LGPD */}
      {activeSubTab === "DIAGNOSTICO_LGPD" ? (
        <div
          id="analytics-panel-DIAGNOSTICO_LGPD"
          role="tabpanel"
          aria-labelledby="analytics-tab-DIAGNOSTICO_LGPD"
          className="card"
          style={{ marginBottom: 0 }}
        >
          <div className="edital-card-header" style={{ marginBottom: "0.85rem" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.08rem", color: "var(--navy-900)" }}>
                Escolhas dos Usuários nas Preferências de Privacidade e Cookies (LGPD)
              </h3>
              <p className="form-hint" style={{ margin: "0.18rem 0 0" }}>
                Resumo das decisões tomadas pelos visitantes nos últimos {janelaDias} dias.
              </p>
            </div>
            <button
              type="button"
              className="btn-outline-brand"
              style={{ fontSize: "0.8rem", padding: "0.32rem 0.7rem" }}
              onClick={() => setActiveSubTab("CONFIG_LGPD_TAGS")}
            >
              Configurar Aviso LGPD →
            </button>
          </div>

          <div className="kpi-grid" style={{ marginBottom: "1.2rem" }}>
            <div className="kpi-card">
              <span className="kpi-value">{lgpd.taxa_adesao_estatisticas_pct}%</span>
              <span className="kpi-label">Adesão a Estatísticas &amp; Performance</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{lgpd.aceite_completo}</span>
              <span className="kpi-label">Aceite Completo</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{lgpd.personalizado_estatisticas}</span>
              <span className="kpi-label">Personalizado (Performance)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{lgpd.apenas_essenciais}</span>
              <span className="kpi-label">Apenas Essenciais</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{lgpd.revogacoes_ou_alteracoes}</span>
              <span className="kpi-label">Revisões na Central LGPD</span>
            </div>
          </div>

          <h3 style={{ margin: "0 0 0.65rem", fontSize: "1.02rem", color: "var(--navy-900)" }}>
            Diagnóstico Automático &amp; Ações para Aumentar a Performance
          </h3>

          {recomendacoes.length === 0 ? (
            <p className="form-hint" style={{ margin: 0 }}>
              Nenhuma recomendação pendente para o período selecionado.
            </p>
          ) : (
            <div style={{ display: "grid", gap: "0.65rem" }}>
              {recomendacoes.map((rec, idx) => {
                const shortcut = resolveShortcutForRecommendation(rec);
                return (
                  <div
                    key={idx}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      padding: "0.85rem 1rem",
                      backgroundColor: "var(--bg)",
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.75rem",
                    }}
                  >
                    <div style={{ flex: "1 1 420px" }}>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: "0.45rem",
                          marginBottom: "0.25rem",
                        }}
                      >
                        <span
                          className={
                            rec.prioridade === "ALTA" ? "badge-warn" : "badge-status"
                          }
                          style={{ fontSize: "0.7rem" }}
                        >
                          {rec.area}
                        </span>
                        <strong style={{ fontSize: "0.92rem", color: "var(--navy-900)" }}>
                          {rec.titulo}
                        </strong>
                      </div>
                      <p className="form-hint" style={{ margin: 0 }}>
                        <strong>Recomendação:</strong> {rec.acao_recomendada}
                      </p>
                    </div>

                    {shortcut ? (
                      <button
                        type="button"
                        className="btn-outline-brand"
                        style={{ fontSize: "0.78rem", padding: "0.32rem 0.68rem" }}
                        onClick={() => setActiveSubTab(shortcut.targetTab)}
                      >
                        {shortcut.buttonLabel}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* SUB-ABA 2: Velocidade Real do Sistema por Página (Web Vitals: TTFB & LCP) */}
      {activeSubTab === "VELOCIDADE_WEB_VITALS" ? (
        <div
          id="analytics-panel-VELOCIDADE_WEB_VITALS"
          role="tabpanel"
          aria-labelledby="analytics-tab-VELOCIDADE_WEB_VITALS"
          className="card"
          style={{ marginBottom: 0 }}
        >
          <div className="edital-card-header" style={{ marginBottom: "0.85rem" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.08rem", color: "var(--navy-900)" }}>
                Performance Real do Sistema no Navegador dos Usuários (Web Vitals)
              </h3>
              <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
                Medição real do tempo de resposta do servidor (<code>TTFB</code>) e da abertura
                visual completa (<code>LCP</code>, meta Google <code>&lt;= 2500 ms</code>) nos
                últimos {janelaDias} dias.
              </p>
            </div>
            <span className={badgeClassForSaude(perf.status_geral)}>
              Saúde Geral:{" "}
              {perf.status_geral === "EXCELENTE"
                ? "Excelente"
                : perf.status_geral === "ATENCAO"
                  ? "Atenção"
                  : "Otimizar"}
            </span>
          </div>

          <div className="kpi-grid" style={{ marginBottom: "1rem" }}>
            <div className="kpi-card">
              <span className="kpi-value">
                {perf.total_amostras > 0 ? `${perf.avg_ttfb_ms} ms` : "—"}
              </span>
              <span className="kpi-label">Resposta Média Servidor (TTFB)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">
                {perf.total_amostras > 0 ? `${perf.avg_lcp_ms} ms` : "—"}
              </span>
              <span className="kpi-label">Carregamento Visual (LCP)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">
                {perf.total_amostras > 0 ? `${perf.indice_rapidez_pct}%` : "100%"}
              </span>
              <span className="kpi-label">Acessos Rápidos (&lt;= 2.5s)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{perf.total_amostras}</span>
              <span className="kpi-label">Carregamentos Medidos</span>
            </div>
          </div>

          {perf.por_rota.length === 0 ? (
            <p className="form-hint" style={{ margin: 0 }}>
              Nenhuma amostra de velocidade acumulada neste período ainda. Assim que os visitantes
              autorizarem <strong>Estatísticas &amp; Performance</strong> no aviso LGPD, os tempos
              por rota aparecerão aqui.
            </p>
          ) : (
            <ResponsiveTable ariaLabel="Performance Web Vitals por página e dispositivo">
              <table className="data-table data-table-stacked">
                <caption>Velocidade média real por grupo de páginas e tipo de tela</caption>
                <thead>
                  <tr>
                    <th scope="col">Página / Rota</th>
                    <th scope="col">Dispositivo</th>
                    <th scope="col">Amostras</th>
                    <th scope="col">Servidor (TTFB)</th>
                    <th scope="col">Pintura Principal (LCP)</th>
                    <th scope="col">% Rápidos</th>
                    <th scope="col">Diagnóstico</th>
                  </tr>
                </thead>
                <tbody>
                  {perf.por_rota.map((r, idx) => (
                    <tr key={`${r.rota_grupo}-${r.dispositivo}-${idx}`}>
                      <td data-label="Página / Rota">
                        <strong>{r.rota_label}</strong>
                      </td>
                      <td data-label="Dispositivo">{labelDispositivo(r.dispositivo)}</td>
                      <td data-label="Amostras">{r.amostras}</td>
                      <td data-label="Servidor (TTFB)">
                        <code>{r.avg_ttfb_ms} ms</code>
                      </td>
                      <td data-label="Pintura Principal (LCP)">
                        <code>{r.avg_lcp_ms} ms</code>
                      </td>
                      <td data-label="% Rápidos">{r.rapidos_pct}%</td>
                      <td data-label="Diagnóstico">
                        <span className={badgeClassForSaude(r.status_saude)}>
                          {r.status_saude === "EXCELENTE"
                            ? "Rápida"
                            : r.status_saude === "ATENCAO"
                              ? "Moderada"
                              : "Otimizar"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </div>
      ) : null}

      {/* SUB-ABA 3: Perfil Técnico dos Usuários, Horários de Pico (BRT) & Páginas Demandadas */}
      {activeSubTab === "PERFIL_HORARIOS" ? (
        <div
          id="analytics-panel-PERFIL_HORARIOS"
          role="tabpanel"
          aria-labelledby="analytics-tab-PERFIL_HORARIOS"
          className="card"
          style={{ marginBottom: 0 }}
        >
          <h3 style={{ marginTop: 0, fontSize: "1.08rem", color: "var(--navy-900)" }}>
            Perfil Técnico dos Usuários &amp; Horários de Pico (Últimos {janelaDias} Dias)
          </h3>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
              gap: "1rem",
              marginBottom: "1.1rem",
            }}
          >
            {/* Dispositivos e Qualidade de Rede */}
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "0.9rem 1rem",
                backgroundColor: "var(--bg)",
              }}
            >
              <h4 style={{ marginTop: 0, marginBottom: "0.65rem", fontSize: "0.94rem" }}>
                Dispositivos e Qualidade de Conexão
              </h4>
              <div style={{ display: "grid", gap: "0.45rem", fontSize: "0.88rem" }}>
                <div>
                  <strong>Celulares (Smartphones):</strong> {perfil.dispositivos.mobile}
                </div>
                <div>
                  <strong>Tablets:</strong> {perfil.dispositivos.tablet}
                </div>
                <div>
                  <strong>Computadores (Desktop):</strong> {perfil.dispositivos.desktop}
                </div>
                <div>
                  <strong>Participação Mobile:</strong>{" "}
                  <span className="badge-status">{perfil.dispositivos.mobile_pct}%</span>
                </div>
                <div
                  style={{
                    marginTop: "0.35rem",
                    paddingTop: "0.45rem",
                    borderTop: "1px solid var(--border-subtle)",
                  }}
                >
                  <strong>Wi-Fi / 4G Rápido:</strong> {perfil.conexoes.rapida_wifi_4g} •{" "}
                  <strong>Rede Móvel Lenta (2G/3G):</strong> {perfil.conexoes.movel_lenta_3g_2g} (
                  {perfil.conexoes.movel_lenta_pct}%)
                </div>
              </div>
            </div>

            {/* Turnos de Horário de Pico BRT */}
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "0.9rem 1rem",
                backgroundColor: "var(--bg)",
              }}
            >
              <h4 style={{ marginTop: 0, marginBottom: "0.65rem", fontSize: "0.94rem" }}>
                Distribuição por Turno (BRT) • Pico: {perfil.turno_lider}
              </h4>
              {perfil.horarios_pico_brt.length === 0 ? (
                <p className="form-hint" style={{ margin: 0 }}>
                  Sem distribuição por turno registrada no período.
                </p>
              ) : (
                <div style={{ display: "grid", gap: "0.55rem" }}>
                  {perfil.horarios_pico_brt.map((t) => (
                    <div key={t.codigo}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "0.82rem",
                          marginBottom: "0.2rem",
                        }}
                      >
                        <span>{t.label}</span>
                        <strong>
                          {t.acessos} ({t.percentual}%)
                        </strong>
                      </div>
                      <div
                        style={{
                          height: "7px",
                          borderRadius: "999px",
                          backgroundColor: "#e2e8f0",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, t.percentual)}%`,
                            height: "100%",
                            backgroundColor: "var(--primary)",
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <h4 style={{ margin: "0 0 0.55rem", fontSize: "0.96rem", color: "var(--navy-900)" }}>
            Páginas Públicas Mais Demandadas pelos Usuários
          </h4>
          {perfil.paginas_mais_acessadas.length === 0 ? (
            <p className="form-hint" style={{ margin: 0 }}>
              Ainda não há ranking por grupo de páginas neste período.
            </p>
          ) : (
            <ResponsiveTable ariaLabel="Páginas públicas mais acessadas">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Grupo de Página / Rota</th>
                    <th scope="col">Acessos Medidos</th>
                    <th scope="col">Participação (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {perfil.paginas_mais_acessadas.map((pg) => (
                    <tr key={pg.rota_grupo}>
                      <td>
                        <strong>{pg.rota_label}</strong>
                      </td>
                      <td>{pg.acessos}</td>
                      <td>{pg.percentual}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </div>
      ) : null}

      {/* SUB-ABA 4: Geolocalização Anônima & Polos para Direcionamento de Campanhas */}
      {activeSubTab === "GEOLOCALIZACAO_POLOS" ? (
        <div
          id="analytics-panel-GEOLOCALIZACAO_POLOS"
          role="tabpanel"
          aria-labelledby="analytics-tab-GEOLOCALIZACAO_POLOS"
          className="card"
          style={{ marginBottom: 0 }}
        >
          <div className="edital-card-header" style={{ marginBottom: "0.85rem" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.08rem", color: "var(--navy-900)" }}>
                Geolocalização Regional &amp; Polos para Direcionamento de Campanhas (Últimos{" "}
                {janelaDias} Dias)
              </h3>
              <p className="form-hint" style={{ margin: "0.18rem 0 0" }}>
                Resolução passiva em memória RAM (zero armazenamento de IP bruto e agrupamento{" "}
                <em>k-anonimato &gt;= {geo.k_anonimato_minimo}</em>) combinada à afinidade
                territorial dos editais consultados.
              </p>
            </div>
            <span className="badge-status">LGPD • Zero IP Armazenado</span>
          </div>

          <div className="kpi-grid" style={{ marginBottom: "1.15rem" }}>
            <div className="kpi-card">
              <span className="kpi-value" style={{ fontSize: "1.2rem" }}>
                {geo.uf_lider}
              </span>
              <span className="kpi-label">Estado (UF) Líder de Origem</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value" style={{ fontSize: "1.2rem" }}>
                {geo.macro_regiao_lider}
              </span>
              <span className="kpi-label">Macro-Região Predominante</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{geo.ufs_alcancadas_count}</span>
              <span className="kpi-label">Estados (UFs) Alcançados</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value" style={{ fontSize: "1.2rem" }}>
                {geo.uf_maior_interesse_certame}
              </span>
              <span className="kpi-label">UF de Maior Interesse em Editais</span>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
              gap: "1rem",
              marginBottom: "1.1rem",
            }}
          >
            {/* Estados de Origem */}
            <div>
              <h4 style={{ marginTop: 0, fontSize: "0.96rem", color: "var(--navy-900)" }}>
                Distribuição por Estado (UF de Conexão)
              </h4>
              {geo.por_uf_origem.length === 0 ? (
                <p className="form-hint">
                  Nenhuma interação geográfica consolidada no período selecionado.
                </p>
              ) : (
                <ResponsiveTable ariaLabel="Acessos por Estado UF">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Estado (UF)</th>
                        <th scope="col">Leituras Editais</th>
                        <th scope="col">Interações (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {geo.por_uf_origem.map((row) => (
                        <tr key={row.uf}>
                          <td>
                            <strong>
                              {row.uf in { EXTERIOR: 1, NAO_IDENTIFICADA: 1 }
                                ? row.uf_nome
                                : `${row.uf} — ${row.uf_nome}`}
                            </strong>
                            <div className="form-hint">{row.macro_regiao_label}</div>
                          </td>
                          <td>{row.leituras_editais}</td>
                          <td>
                            {row.acessos} ({row.percentual}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              )}
            </div>

            {/* Municípios-Polo com proteção k-anonimato */}
            <div>
              <h4 style={{ marginTop: 0, fontSize: "0.96rem", color: "var(--navy-900)" }}>
                Municípios-Polo Identificados (Proteção k-Anonimato &gt;= {geo.k_anonimato_minimo})
              </h4>
              {geo.cidades_polo.length === 0 ? (
                <p className="form-hint">
                  Sem municípios-polo identificados no período (requer cabeçalho de borda CDN ou
                  base offline <code>.mmdb</code> sob consentimento LGPD).
                </p>
              ) : (
                <ResponsiveTable ariaLabel="Municípios-polo para direcionamento de campanhas">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Município / Polo</th>
                        <th scope="col">Interações (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {geo.cidades_polo.map((c, idx) => (
                        <tr key={`${c.cidade_label}-${idx}`}>
                          <td>
                            <strong>{c.cidade_label}</strong>
                          </td>
                          <td>
                            {c.acessos} ({c.percentual}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              )}
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))",
              gap: "1rem",
            }}
          >
            {/* Afinidade Territorial do Edital (Imune ao CGNAT 4G) */}
            <div>
              <h4 style={{ marginTop: 0, fontSize: "0.96rem", color: "var(--navy-900)" }}>
                Interesse Real por UF do Certame Consultado (Imune ao 4G CGNAT)
              </h4>
              {geo.afinidade_por_uf_certame.length === 0 ? (
                <p className="form-hint">
                  Nenhuma consulta a edital ou comunicado vinculado a UF neste período.
                </p>
              ) : (
                <ResponsiveTable ariaLabel="Interesse territorial por UF do edital">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">UF do Edital / Órgão</th>
                        <th scope="col">Interesse (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {geo.afinidade_por_uf_certame.map((af) => (
                        <tr key={af.uf}>
                          <td>
                            <strong>
                              {af.uf} — {af.uf_nome}
                            </strong>
                          </td>
                          <td>
                            {af.interacoes} ({af.percentual}%)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              )}
            </div>

            {/* Cruzamento UF x Campanha UTM */}
            <div>
              <h4 style={{ marginTop: 0, fontSize: "0.96rem", color: "var(--navy-900)" }}>
                Desempenho de Campanhas UTM por Estado (UF × Canal)
              </h4>
              {geo.campanhas_por_uf.length === 0 ? (
                <p className="form-hint">
                  Nenhum cruzamento regional de campanha UTM contabilizado ainda.
                </p>
              ) : (
                <ResponsiveTable ariaLabel="Cruzamento de campanhas UTM por estado">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">UF</th>
                        <th scope="col">Campanha / Canal</th>
                        <th scope="col">Interações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {geo.campanhas_por_uf.map((cp, idx) => (
                        <tr key={`${cp.uf}-${cp.utm_campaign}-${idx}`}>
                          <td>
                            <strong>{cp.uf}</strong>
                          </td>
                          <td>
                            <code>{cp.utm_campaign}</code> ({cp.utm_source})
                          </td>
                          <td>{cp.interacoes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* SUB-ABA 5: Funil da Jornada Pública & Campanhas UTM */}
      {activeSubTab === "FUNIL_UTM" ? (
        <div
          id="analytics-panel-FUNIL_UTM"
          role="tabpanel"
          aria-labelledby="analytics-tab-FUNIL_UTM"
          className="card"
          style={{ marginBottom: 0 }}
        >
          <h3 style={{ marginTop: 0, fontSize: "1.08rem", color: "var(--navy-900)" }}>
            Funil de Navegação Pública &amp; Campanhas UTM (Últimos {janelaDias} Dias)
          </h3>

          <div className="kpi-grid" style={{ marginBottom: "1.1rem" }}>
            <div className="kpi-card">
              <span className="kpi-value">{funil.visitas_vitrine}</span>
              <span className="kpi-label">Visitas na Home</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{funil.cliques_hero}</span>
              <span className="kpi-label">Cliques no Hero</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{funil.leituras_noticias}</span>
              <span className="kpi-label">Leituras de Notícias</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{funil.leituras_editais}</span>
              <span className="kpi-label">Leituras de Editais</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{funil.leituras_engajadas_30s || 0}</span>
              <span className="kpi-label">Leituras Engajadas (&gt;= 30s)</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{funil.inicios_inscricao}</span>
              <span className="kpi-label">Inícios de Inscrição</span>
            </div>
            <div className="kpi-card">
              <span className="kpi-value">{funil.solicitacoes_b2g}</span>
              <span className="kpi-label">Contatos B2G Órgãos</span>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
              gap: "1rem",
            }}
          >
            <div>
              <h4 style={{ marginTop: 0, fontSize: "0.96rem" }}>
                Principais Origens (utm_source)
              </h4>
              {funil.canais_origem.length === 0 ? (
                <p className="form-hint">Nenhum evento de tráfego contabilizado no período.</p>
              ) : (
                <ResponsiveTable ariaLabel="Origens de tráfego por canal">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Origem / Mídia</th>
                        <th scope="col">Interações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {funil.canais_origem.map((c, idx) => (
                        <tr key={idx}>
                          <td>
                            <strong>{c.utm_source}</strong> ({c.utm_medium})
                          </td>
                          <td>{c.eventos}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              )}
            </div>

            <div>
              <h4 style={{ marginTop: 0, fontSize: "0.96rem" }}>
                Campanhas Rastreadas (utm_campaign)
              </h4>
              {funil.campanhas_utm.length === 0 ? (
                <p className="form-hint">Nenhuma campanha UTM registrada ainda.</p>
              ) : (
                <ResponsiveTable ariaLabel="Desempenho por campanha UTM">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th scope="col">Campanha</th>
                        <th scope="col">Interações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {funil.campanhas_utm.map((cp, idx) => (
                        <tr key={idx}>
                          <td>
                            <code>{cp.utm_campaign}</code> ({cp.utm_source})
                          </td>
                          <td>{cp.eventos}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ResponsiveTable>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* SUB-ABA 5: Governança do Aviso LGPD e Integrações de Mercado */}
      {activeSubTab === "CONFIG_LGPD_TAGS" ? (
        <form
          id="analytics-panel-CONFIG_LGPD_TAGS"
          role="tabpanel"
          aria-labelledby="analytics-tab-CONFIG_LGPD_TAGS"
          className="card"
          style={{ marginBottom: 0 }}
          onSubmit={onSalvarFerramentas}
        >
          <h3 style={{ marginTop: 0, fontSize: "1.08rem", color: "var(--navy-900)" }}>
            Configuração do Aviso de Privacidade (LGPD) &amp; Ferramentas Externas de Tráfego
          </h3>
          <p className="form-hint" style={{ marginTop: 0 }}>
            Controle a exibição do aviso de{" "}
            <strong>Preferências de Privacidade e Cookies (LGPD)</strong> e os identificadores
            externos opcionais. Por blindagem arquitetural (Regra 01), tags externas atuam
            exclusivamente nas páginas públicas e permanecem bloqueadas na Área do Candidato e na
            Gestão Interna.
          </p>

          <div className="form-grid-12">
            <div className="form-field col-12" style={{ marginBottom: "0.35rem" }}>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.55rem",
                  fontWeight: 700,
                  cursor: "pointer",
                  color: "var(--navy-900)",
                }}
              >
                <input
                  type="checkbox"
                  checked={ferramentas.banner_consentimento_ativo}
                  disabled={!canEdit || isBusy}
                  onChange={(e) =>
                    onChangeFerramentas((p) => ({
                      ...p,
                      banner_consentimento_ativo: e.target.checked,
                    }))
                  }
                />
                <span>
                  Avisar novos visitantes com a barra de Preferências de Privacidade e Cookies
                  (LGPD) nas páginas públicas
                </span>
              </label>

              <div style={{ marginTop: "0.55rem" }}>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.55rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(ferramentas.priorizar_hero_por_uf_visitante)}
                    disabled={!canEdit || isBusy}
                    onChange={(e) =>
                      onChangeFerramentas((p) => ({
                        ...p,
                        priorizar_hero_por_uf_visitante: e.target.checked,
                      }))
                    }
                  />
                  <span>
                    Priorizar automaticamente no <code>.hero-banner</code> campanhas e notícias do
                    Estado (<code>UF</code>) do visitante quando identificado sob consentimento LGPD
                  </span>
                </label>
              </div>
            </div>

            <div className="form-field col-4">
              <label htmlFor="tag-gtm" className="form-label">
                Google Tag Manager (GTM-...)
              </label>
              <ClearableInput
                id="tag-gtm"
                type="text"
                placeholder="Ex.: GTM-ABC1234"
                value={ferramentas.gtm_container_id}
                disabled={!canEdit || isBusy}
                onValueChange={(v) =>
                  onChangeFerramentas((p) => ({ ...p, gtm_container_id: v }))
                }
                onClear={() =>
                  onChangeFerramentas((p) => ({ ...p, gtm_container_id: "" }))
                }
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="tag-ga4" className="form-label">
                Google Analytics 4 (G-...)
              </label>
              <ClearableInput
                id="tag-ga4"
                type="text"
                placeholder="Ex.: G-1A2B3C4D5E"
                value={ferramentas.ga4_measurement_id}
                disabled={!canEdit || isBusy}
                onValueChange={(v) =>
                  onChangeFerramentas((p) => ({ ...p, ga4_measurement_id: v }))
                }
                onClear={() =>
                  onChangeFerramentas((p) => ({ ...p, ga4_measurement_id: "" }))
                }
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="tag-gads" className="form-label">
                Google Ads (AW-...)
              </label>
              <ClearableInput
                id="tag-gads"
                type="text"
                placeholder="Ex.: AW-987654321"
                value={ferramentas.google_ads_id}
                disabled={!canEdit || isBusy}
                onValueChange={(v) =>
                  onChangeFerramentas((p) => ({ ...p, google_ads_id: v }))
                }
                onClear={() =>
                  onChangeFerramentas((p) => ({ ...p, google_ads_id: "" }))
                }
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="tag-pixel" className="form-label">
                Meta Pixel ID (Instagram / Facebook)
              </label>
              <ClearableInput
                id="tag-pixel"
                type="text"
                placeholder="Ex.: 123456789012345"
                value={ferramentas.meta_pixel_id}
                disabled={!canEdit || isBusy}
                onValueChange={(v) =>
                  onChangeFerramentas((p) => ({ ...p, meta_pixel_id: v }))
                }
                onClear={() =>
                  onChangeFerramentas((p) => ({ ...p, meta_pixel_id: "" }))
                }
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="tag-li" className="form-label">
                LinkedIn Insight Partner ID (B2G)
              </label>
              <ClearableInput
                id="tag-li"
                type="text"
                placeholder="Ex.: 5432109"
                value={ferramentas.linkedin_partner_id}
                disabled={!canEdit || isBusy}
                onValueChange={(v) =>
                  onChangeFerramentas((p) => ({ ...p, linkedin_partner_id: v }))
                }
                onClear={() =>
                  onChangeFerramentas((p) => ({ ...p, linkedin_partner_id: "" }))
                }
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="tag-clarity" className="form-label">
                Microsoft Clarity Project ID (UX Público)
              </label>
              <ClearableInput
                id="tag-clarity"
                type="text"
                placeholder="Ex.: k9x8z7w6v5"
                value={ferramentas.clarity_project_id}
                disabled={!canEdit || isBusy}
                onValueChange={(v) =>
                  onChangeFerramentas((p) => ({ ...p, clarity_project_id: v }))
                }
                onClear={() =>
                  onChangeFerramentas((p) => ({ ...p, clarity_project_id: "" }))
                }
              />
            </div>
          </div>

          {canEdit ? (
            <div className="form-actions-bar">
              <AsyncActionButton
                type="submit"
                className="btn-solid-brand"
                anyBusy={isBusy}
                loading={isActionBusy("mkt-salvar-config")}
                loadingLabel="Salvando preferências..."
              >
                Salvar Governança LGPD e Integrações de Tráfego
              </AsyncActionButton>
            </div>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
