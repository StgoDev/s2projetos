"use client";

import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ClearableInput from "@/components/ClearableInput";
import ResponsiveTable from "@/components/ResponsiveTable";
import type {
  MarketingEstatisticasPerformancePanelData,
  MarketingFerramentasTrafego,
  MarketingTrafficSummary,
} from "@/domain/marketing/MarketingTypes";

interface MarketingAnalyticsPerformancePanelProps {
  initialPanel: MarketingEstatisticasPerformancePanelData | undefined;
  fallbackTrafego30d: MarketingTrafficSummary;
  ferramentas: MarketingFerramentasTrafego;
  canEdit: boolean;
  isBusy: boolean;
  isActionBusy: (key: string) => boolean;
  onChangeFerramentas: (updater: (prev: MarketingFerramentasTrafego) => MarketingFerramentasTrafego) => void;
  onSalvarFerramentas: (e: FormEvent) => Promise<void>;
  onTrocarJanelaDias: (dias: number) => Promise<void>;
}

function buildFallbackPanel(
  trafego: MarketingTrafficSummary
): MarketingEstatisticasPerformancePanelData {
  const totalDisp = trafego.dispositivos.mobile + trafego.dispositivos.desktop;
  const mobilePct =
    totalDisp > 0 ? Math.round((trafego.dispositivos.mobile / totalDisp) * 1000) / 10 : 0;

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
  const panel = initialPanel || buildFallbackPanel(fallbackTrafego30d);
  const {
    janela_dias: janelaDias,
    consentimento_lgpd: lgpd,
    perfil_usuarios: perfil,
    performance_sistema: perf,
    funil_jornada: funil,
    recomendacoes_otimizacao: recomendacoes,
  } = panel;

  return (
    <div style={{ display: "grid", gap: "1.1rem" }}>
      {/* Barra de Período e Governança LGPD */}
      <div className="card">
        <div className="edital-card-header" style={{ marginBottom: "0.9rem" }}>
          <div>
            <h2 style={{ margin: 0 }}>
              Preferências LGPD, Perfil de Usuários &amp; Performance do Sistema
            </h2>
            <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
              Indicadores 100% anônimos e agregados coletados sob consentimento LGPD para entender o
              comportamento dos candidatos e otimizar a velocidade real da plataforma.
            </p>
          </div>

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
        </div>

        {/* Recomendações Práticas do PerformanceInsightEngine */}
        {recomendacoes.length > 0 ? (
          <div style={{ marginBottom: "1.1rem" }}>
            <h3 style={{ margin: "0 0 0.6rem", fontSize: "0.96rem", color: "var(--navy-900)" }}>
              Diagnóstico Automático &amp; Ações para Aumentar a Performance
            </h3>
            <div style={{ display: "grid", gap: "0.6rem" }}>
              {recomendacoes.map((rec, idx) => (
                <div
                  key={idx}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    padding: "0.75rem 0.95rem",
                    backgroundColor: "var(--bg)",
                  }}
                >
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
                    <strong style={{ fontSize: "0.9rem", color: "var(--navy-900)" }}>
                      {rec.titulo}
                    </strong>
                  </div>
                  <p className="form-hint" style={{ margin: 0 }}>
                    <strong>Recomendação:</strong> {rec.acao_recomendada}
                  </p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Termômetro de Adesão às Preferências de Privacidade e Cookies (LGPD) */}
        <h3 style={{ margin: "0 0 0.6rem", fontSize: "0.96rem", color: "var(--navy-900)" }}>
          Escolhas dos Usuários nas Preferências de Privacidade e Cookies (LGPD)
        </h3>
        <div className="kpi-grid">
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
      </div>

      {/* BLOCO 2: Velocidade Real do Sistema por Página (Web Vitals: TTFB & LCP) */}
      <div className="card">
        <div className="edital-card-header" style={{ marginBottom: "0.8rem" }}>
          <div>
            <h2 style={{ margin: 0 }}>
              Performance Real do Sistema no Navegador dos Usuários (Web Vitals)
            </h2>
            <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
              Medição real do tempo de resposta do servidor (<code>TTFB</code>) e da abertura visual
              completa (<code>LCP</code>, meta Google <code>&lt;= 2500 ms</code>).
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
            autorizarem <strong>Estatísticas &amp; Performance</strong> no aviso LGPD, os tempos por
            rota aparecerão aqui.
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

      {/* BLOCO 3: Entendimento do Usuário — Dispositivos, Rede e Horários de Pico (BRT) */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          Perfil Técnico dos Usuários &amp; Horários de Pico (Horário de Brasília)
        </h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
            gap: "1.1rem",
          }}
        >
          {/* Dispositivos e Qualidade de Rede */}
          <div
            style={{
              border: "1px solid var(--border)",
              borderRadius: "8px",
              padding: "0.85rem 1rem",
              backgroundColor: "var(--bg)",
            }}
          >
            <h3 style={{ marginTop: 0, fontSize: "0.95rem" }}>
              Dispositivos e Qualidade de Conexão
            </h3>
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
              padding: "0.85rem 1rem",
              backgroundColor: "var(--bg)",
            }}
          >
            <h3 style={{ marginTop: 0, fontSize: "0.95rem" }}>
              Distribuição por Turno (BRT) • Pico: {perfil.turno_lider}
            </h3>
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
      </div>

      {/* BLOCO 4: Funil da Jornada Pública & Campanhas UTM */}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>
          Funil de Navegação Pública &amp; Campanhas UTM (Últimos {janelaDias} Dias)
        </h2>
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
            <h3 style={{ marginTop: 0, fontSize: "1rem" }}>Principais Origens (utm_source)</h3>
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
            <h3 style={{ marginTop: 0, fontSize: "1rem" }}>
              Campanhas Rastreadas (utm_campaign)
            </h3>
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

      {/* BLOCO 5: Governança do Aviso LGPD e Integrações de Mercado */}
      <form className="card" onSubmit={onSalvarFerramentas}>
        <h2 style={{ marginTop: 0 }}>
          Configuração do Aviso de Privacidade (LGPD) &amp; Ferramentas Externas de Tráfego
        </h2>
        <p className="form-hint" style={{ marginTop: 0 }}>
          Controle a exibição do aviso de <strong>Preferências de Privacidade e Cookies (LGPD)</strong>{" "}
          e os identificadores externos opcionais. Por blindagem arquitetural (Regra 01), tags
          externas atuam exclusivamente nas páginas públicas e permanecem bloqueadas na Área do
          Candidato e na Gestão Interna.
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
                Avisar novos visitantes com a barra de Preferências de Privacidade e Cookies (LGPD)
                nas páginas públicas
              </span>
            </label>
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
              onValueChange={(v) => onChangeFerramentas((p) => ({ ...p, gtm_container_id: v }))}
              onClear={() => onChangeFerramentas((p) => ({ ...p, gtm_container_id: "" }))}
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
              onValueChange={(v) => onChangeFerramentas((p) => ({ ...p, ga4_measurement_id: v }))}
              onClear={() => onChangeFerramentas((p) => ({ ...p, ga4_measurement_id: "" }))}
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
              onValueChange={(v) => onChangeFerramentas((p) => ({ ...p, google_ads_id: v }))}
              onClear={() => onChangeFerramentas((p) => ({ ...p, google_ads_id: "" }))}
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
              onValueChange={(v) => onChangeFerramentas((p) => ({ ...p, meta_pixel_id: v }))}
              onClear={() => onChangeFerramentas((p) => ({ ...p, meta_pixel_id: "" }))}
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
              onValueChange={(v) => onChangeFerramentas((p) => ({ ...p, linkedin_partner_id: v }))}
              onClear={() => onChangeFerramentas((p) => ({ ...p, linkedin_partner_id: "" }))}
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
              onValueChange={(v) => onChangeFerramentas((p) => ({ ...p, clarity_project_id: v }))}
              onClear={() => onChangeFerramentas((p) => ({ ...p, clarity_project_id: "" }))}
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
    </div>
  );
}
