"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  LgpdConsentPolicy,
  type LgpdConsentSnapshot,
} from "@/domain/marketing/LgpdConsentPolicy";

interface LgpdConsentCenterProps {
  hydrated: boolean;
  bannerAtivo: boolean;
  isProtectedRoute: boolean;
  consent: LgpdConsentSnapshot;
  modalOpen: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
  onSaveConsent: (next: LgpdConsentSnapshot) => void;
}

/**
 * Central Institucional de Preferências de Privacidade e Cookies (LGPD — Lei 13.709/2018):
 * - Aviso suspenso automático no 1º acesso às páginas públicas (sem auto-fechamento e sem rolar a tela);
 * - Modal acessível completo acionável em 100% das rotas pelo botão do rodapé;
 * - Recusa ("Apenas Essenciais") em 1 clique com o mesmo destaque visual do aceite (Guia ANPD).
 */
export default function LgpdConsentCenter({
  hydrated,
  bannerAtivo,
  isProtectedRoute,
  consent,
  modalOpen,
  onOpenModal,
  onCloseModal,
  onSaveConsent,
}: LgpdConsentCenterProps) {
  const [mounted, setMounted] = useState(false);
  const [draftPerf, setDraftPerf] = useState<boolean>(consent.performance_stats);
  const [draftMkt, setDraftMkt] = useState<boolean>(consent.marketing_public);
  const closeModalRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    setDraftPerf(consent.decided ? consent.performance_stats : true);
    setDraftMkt(consent.decided ? consent.marketing_public : true);
    const raf = window.requestAnimationFrame(() => {
      closeModalRef.current?.focus({ preventScroll: true });
    });
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseModal();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    modalOpen,
    consent.decided,
    consent.performance_stats,
    consent.marketing_public,
    onCloseModal,
  ]);

  if (!hydrated || !mounted) {
    return null;
  }

  const showFirstVisitBar = !isProtectedRoute && bannerAtivo && !consent.decided && !modalOpen;

  return (
    <>
      {/* Barra Suspensa de Primeiro Acesso (LGPD / ANPD — zero auto-close e zero scroll jump) */}
      {showFirstVisitBar
        ? createPortal(
            <div
              role="region"
              aria-label="Aviso de Preferências de Privacidade e Cookies LGPD"
              style={{
                position: "fixed",
                bottom: "1rem",
                left: "50%",
                transform: "translateX(-50%)",
                width: "min(980px, calc(100% - 1.5rem))",
                zIndex: 10025,
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                boxShadow: "0 18px 44px rgba(15, 23, 42, 0.24)",
                padding: "1rem 1.2rem",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.9rem",
              }}
            >
              <div style={{ flex: "1 1 420px", fontSize: "0.86rem", lineHeight: 1.48 }}>
                <div
                  style={{
                    fontWeight: 800,
                    color: "var(--navy-900)",
                    fontSize: "0.92rem",
                    marginBottom: "0.2rem",
                  }}
                >
                  Preferências de Privacidade e Cookies (LGPD)
                </div>
                <span>
                  Utilizamos cookies estritamente necessários para segurança e funcionamento do
                  sistema, e métricas anônimas opcionais para entender o uso das páginas públicas,
                  gerar estatísticas e <strong>melhorar a velocidade e performance</strong> da
                  plataforma (nunca na Área do Candidato). Você pode revisar sua escolha a qualquer
                  momento no rodapé.
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "0.5rem",
                }}
              >
                <button
                  type="button"
                  className="btn-outline-brand"
                  style={{ fontSize: "0.82rem", padding: "0.42rem 0.78rem" }}
                  onClick={() => onSaveConsent(LgpdConsentPolicy.essentialOnly())}
                >
                  Apenas Essenciais
                </button>
                <button
                  type="button"
                  className="btn-outline-brand"
                  style={{ fontSize: "0.82rem", padding: "0.42rem 0.78rem", fontWeight: 700 }}
                  onClick={onOpenModal}
                >
                  Personalizar
                </button>
                <button
                  type="button"
                  className="btn-solid-brand"
                  style={{ fontSize: "0.82rem", padding: "0.42rem 0.9rem" }}
                  onClick={() => onSaveConsent(LgpdConsentPolicy.acceptAll())}
                >
                  Aceitar Todos
                </button>
              </div>
            </div>,
            document.body
          )
        : null}

      {/* Modal Granular: Preferências de Privacidade e Cookies (LGPD) */}
      {modalOpen
        ? createPortal(
            <div
              className="confirm-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="lgpd-prefs-modal-title"
              style={{ zIndex: 10035, padding: "1rem" }}
              onClick={(e) => {
                if (e.target === e.currentTarget) onCloseModal();
              }}
            >
              <div
                className="confirm-modal-box"
                style={{
                  maxWidth: "680px",
                  width: "min(680px, 96vw)",
                  maxHeight: "90vh",
                  overflowY: "auto",
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    paddingBottom: "0.75rem",
                    marginBottom: "0.85rem",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <div>
                    <span className="badge-status" style={{ fontSize: "0.72rem" }}>
                      Lei Geral de Proteção de Dados • Lei nº 13.709/2018
                    </span>
                    <h2
                      id="lgpd-prefs-modal-title"
                      style={{ margin: "0.3rem 0 0", color: "var(--navy-900)", fontSize: "1.18rem" }}
                    >
                      Preferências de Privacidade e Cookies (LGPD)
                    </h2>
                  </div>

                  <button
                    ref={closeModalRef}
                    type="button"
                    className="btn-outline-brand"
                    style={{ padding: "0.3rem 0.65rem", fontSize: "0.82rem" }}
                    onClick={onCloseModal}
                  >
                    ✕ Fechar
                  </button>
                </div>

                <p style={{ margin: "0 0 0.85rem", fontSize: "0.88rem", lineHeight: 1.5 }}>
                  Na plataforma <strong>S2 Projetos</strong>, você tem controle transparente sobre
                  como suas preferências de navegação são tratadas. Nenhum dado pessoal sensível,
                  CPF ou documento de inscrição é compartilhado com ferramentas de estatística ou
                  marketing.
                </p>

                {isProtectedRoute ? (
                  <div
                    style={{
                      marginBottom: "0.9rem",
                      padding: "0.65rem 0.85rem",
                      borderRadius: "8px",
                      border: "1px solid var(--primary)",
                      backgroundColor: "var(--bg)",
                      fontSize: "0.84rem",
                      fontWeight: 600,
                      color: "var(--navy-900)",
                    }}
                  >
                    Proteção Ativa nesta Área: você está em um ambiente autenticado/restrito. Aqui,
                    qualquer script externo ou coleta de marketing permanece bloqueado
                    independentemente da configuração das páginas públicas.
                  </div>
                ) : null}

                <div style={{ display: "grid", gap: "0.75rem", marginBottom: "1rem" }}>
                  {/* Categoria 1: Estritamente Necessários */}
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      padding: "0.8rem 0.95rem",
                      backgroundColor: "var(--bg)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        marginBottom: "0.25rem",
                      }}
                    >
                      <strong style={{ fontSize: "0.92rem", color: "var(--navy-900)" }}>
                        1. Cookies Estritamente Necessários e Segurança
                      </strong>
                      <span className="badge-status" style={{ fontSize: "0.72rem" }}>
                        Sempre Ativos
                      </span>
                    </div>
                    <p className="form-hint" style={{ margin: 0 }}>
                      Indispensáveis para autenticação segura (<code>HttpOnly</code>), proteção
                      contra fraudes, emissão/consulta de protocolos, acessibilidade e registro da
                      sua própria escolha de privacidade.
                    </p>
                  </div>

                  {/* Categoria 2: Estatísticas de Uso e Performance do Sistema */}
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      padding: "0.8rem 0.95rem",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        cursor: "pointer",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: "0.92rem", color: "var(--navy-900)" }}>
                          2. Estatísticas de Uso e Performance do Sistema
                        </strong>
                        <p className="form-hint" style={{ margin: "0.25rem 0 0" }}>
                          Coleta indicadores 100% anônimos e agregados (tempo de carregamento das
                          páginas <code>TTFB/LCP</code>, tipo de dispositivo celular/computador,
                          qualidade de conexão e horários de pico) para identificarmos gargalos e
                          deixarmos o portal cada vez mais rápido nos dias de edital.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={draftPerf}
                        onChange={(e) => setDraftPerf(e.target.checked)}
                        style={{ width: "1.15rem", height: "1.15rem", marginTop: "0.15rem" }}
                      />
                    </label>
                  </div>

                  {/* Categoria 3: Comunicação e Divulgação de Editais */}
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "8px",
                      padding: "0.8rem 0.95rem",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: "0.75rem",
                        cursor: "pointer",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: "0.92rem", color: "var(--navy-900)" }}>
                          3. Comunicação Institucional e Divulgação de Editais
                        </strong>
                        <p className="form-hint" style={{ margin: "0.25rem 0 0" }}>
                          Permite mensurar a eficácia de campanhas públicas (links UTM, região
                          aproximada em nível de Estado/Cidade sem GPS e sem guardar IP, e
                          ferramentas externas apenas na vitrine pública, jamais na Área do
                          Candidato).
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={draftMkt}
                        onChange={(e) => setDraftMkt(e.target.checked)}
                        style={{ width: "1.15rem", height: "1.15rem", marginTop: "0.15rem" }}
                      />
                    </label>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.6rem",
                    paddingTop: "0.75rem",
                    borderTop: "1px solid var(--border)",
                  }}
                >
                  <button
                    type="button"
                    className="btn-outline-brand"
                    onClick={() => onSaveConsent(LgpdConsentPolicy.essentialOnly())}
                  >
                    Usar Apenas Essenciais
                  </button>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                    <button
                      type="button"
                      className="btn-outline-brand"
                      style={{ fontWeight: 700 }}
                      onClick={() =>
                        onSaveConsent(
                          LgpdConsentPolicy.custom({
                            performanceStats: draftPerf,
                            marketingPublic: draftMkt,
                          })
                        )
                      }
                    >
                      Salvar Minhas Preferências
                    </button>
                    <button
                      type="button"
                      className="btn-solid-brand"
                      onClick={() => onSaveConsent(LgpdConsentPolicy.acceptAll())}
                    >
                      Aceitar Todos
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
