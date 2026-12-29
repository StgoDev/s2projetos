"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createPortal } from "react-dom";
import AsyncActionButton from "@/components/AsyncActionButton";
import { readStoredUtmAttribution } from "@/components/marketing/PublicMarketingOrchestrator";
import { SystemNotice, SystemNoticeBus } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

interface B2gInstitutionalSectionProps {
  nomeFantasia: string;
  emailInstitucional: string;
  telefoneWhatsapp: string;
  horarioAtendimentoBrt: string;
}

/**
 * Seção Executiva B2G na Home para Prefeituras, Câmaras Municipais, Autarquias e Conselhos,
 * com modal 100% assíncrono de solicitação de proposta técnica (Regras 06 e 07).
 */
export default function B2gInstitutionalSection({
  nomeFantasia,
  emailInstitucional,
  telefoneWhatsapp,
  horarioAtendimentoBrt,
}: B2gInstitutionalSectionProps) {
  const { isBusy, isActionBusy, runAction } = useAsyncAction();
  const [modalOpen, setModalOpen] = useState(false);
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [orgaoNome, setOrgaoNome] = useState("");
  const [municipioUf, setMunicipioUf] = useState("");
  const [nomeContato, setNomeContato] = useState("");
  const [cargoContato, setCargoContato] = useState("");
  const [email, setEmail] = useState("");
  const [telefone, setTelefone] = useState("");
  const [escopoDemanda, setEscopoDemanda] = useState("");

  useEffect(() => {
    if (!modalOpen) return;
    const raf = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    });
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape" && !isBusy) {
        ev.preventDefault();
        setModalOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [modalOpen, isBusy]);

  async function handleSubmitProposta(e: FormEvent) {
    e.preventDefault();
    const utm = readStoredUtmAttribution();
    await runAction(
      "enviar-proposta-b2g",
      "Registrando solicitação institucional de proposta técnica",
      async () => {
        try {
          const resp = await fetch("/api/marketing/proposta-b2g", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orgao_nome: orgaoNome,
              municipio_uf: municipioUf,
              nome_contato: nomeContato,
              cargo_contato: cargoContato,
              email_institucional: email,
              telefone,
              escopo_demanda: escopoDemanda,
              utm_source: utm.utm_source,
              utm_campaign: utm.utm_campaign,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            SystemNoticeBus.publish(
              SystemNotice.error(
                data?.detail || "Não foi possível enviar a solicitação institucional.",
                { title: "Verifique os dados informados" }
              )
            );
            return false;
          }
          setModalOpen(false);
          setOrgaoNome("");
          setMunicipioUf("");
          setNomeContato("");
          setCargoContato("");
          setEmail("");
          setTelefone("");
          setEscopoDemanda("");
          SystemNoticeBus.publish(
            SystemNotice.success(
              `Solicitação registrada sob protocolo ${data.protocolo}. Nossa equipe técnica-jurídica entrará em contato pelos canais institucionais informados.`,
              { title: "Solicitação Institucional Recebida" }
            )
          );
          return true;
        } catch {
          SystemNoticeBus.publish(
            SystemNotice.error("Falha de conexão ao registrar solicitação institucional.")
          );
          return false;
        }
      }
    );
  }

  return (
    <>
      <div
        style={{
          marginTop: "2rem",
          background: "linear-gradient(135deg, var(--navy-950) 0%, var(--navy-900) 100%)",
          color: "#ffffff",
          borderRadius: "var(--radius-lg)",
          padding: "clamp(1.5rem, 3vw, 2.25rem)",
          border: "1px solid rgba(255,255,255,0.12)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "1.5rem",
        }}
      >
        <div style={{ maxWidth: "700px" }}>
          <span
            style={{
              display: "inline-block",
              fontSize: "0.76rem",
              fontWeight: 800,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              backgroundColor: "rgba(255,255,255,0.14)",
              padding: "0.22rem 0.65rem",
              borderRadius: "999px",
              marginBottom: "0.55rem",
            }}
          >
            Atendimento a Prefeituras, Câmaras, Autarquias e Conselhos
          </span>
          <h3 style={{ margin: "0 0 0.45rem", fontSize: "1.35rem", color: "#ffffff" }}>
            Planejando realizar Concurso Público ou Processo Seletivo no seu Órgão?
          </h3>
          <p style={{ margin: "0 0 0.55rem", color: "#e2e8f0", fontSize: "0.96rem" }}>
            Solicite apresentação técnica e estudo preliminar à equipe da{" "}
            <strong>{nomeFantasia}</strong>, em estrita observância à Lei nº 14.133/2021 e às
            exigências dos Tribunais de Contas.
          </p>
          <div style={{ fontSize: "0.84rem", color: "#cbd5e1" }}>
            {emailInstitucional ? (
              <span>
                Canal Institucional: <strong>{emailInstitucional}</strong>
              </span>
            ) : null}
            {telefoneWhatsapp ? <span> • Contato: {telefoneWhatsapp}</span> : null}
            {horarioAtendimentoBrt ? <span> • {horarioAtendimentoBrt}</span> : null}
          </div>
        </div>

        <div>
          <button
            type="button"
            className="btn-primary"
            style={{ cursor: "pointer", whiteSpace: "nowrap" }}
            onClick={() => setModalOpen(true)}
          >
            Solicitar Proposta Técnica
          </button>
        </div>
      </div>

      {modalOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              className="confirm-modal-backdrop"
              role="presentation"
              onClick={(e) => {
                if (e.target === e.currentTarget && !isBusy) setModalOpen(false);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                className="confirm-modal-box"
                style={{ maxWidth: "640px", maxHeight: "90vh", overflowY: "auto" }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    marginBottom: "0.75rem",
                  }}
                >
                  <div>
                    <h2 id={titleId} style={{ margin: 0, fontSize: "1.2rem", color: "var(--navy-900)" }}>
                      Solicitar Apresentação / Proposta Técnica ({nomeFantasia})
                    </h2>
                    <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
                      Canal exclusivo para gestores públicos, secretarias, câmaras e comissões
                      organizadoras.
                    </p>
                  </div>
                  <button
                    ref={closeBtnRef}
                    type="button"
                    className="btn-outline-brand"
                    style={{ padding: "0.28rem 0.6rem" }}
                    disabled={isBusy}
                    aria-label="Fechar solicitação institucional"
                    onClick={() => setModalOpen(false)}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleSubmitProposta}>
                  <div className="form-grid-12">
                    <div className="form-field col-8">
                      <label htmlFor="b2g-orgao" className="form-label">
                        Nome do Órgão Público *
                      </label>
                      <input
                        id="b2g-orgao"
                        type="text"
                        required
                        className="form-input"
                        placeholder="Ex.: Prefeitura Municipal / Câmara Municipal..."
                        value={orgaoNome}
                        disabled={isBusy}
                        onChange={(e) => setOrgaoNome(e.target.value)}
                      />
                    </div>

                    <div className="form-field col-4">
                      <label htmlFor="b2g-mun" className="form-label">
                        Município / UF *
                      </label>
                      <input
                        id="b2g-mun"
                        type="text"
                        required
                        className="form-input"
                        placeholder="Ex.: Teresina / PI"
                        value={municipioUf}
                        disabled={isBusy}
                        onChange={(e) => setMunicipioUf(e.target.value)}
                      />
                    </div>

                    <div className="form-field col-7">
                      <label htmlFor="b2g-nome" className="form-label">
                        Nome do Responsável *
                      </label>
                      <input
                        id="b2g-nome"
                        type="text"
                        required
                        className="form-input"
                        value={nomeContato}
                        disabled={isBusy}
                        onChange={(e) => setNomeContato(e.target.value)}
                      />
                    </div>

                    <div className="form-field col-5">
                      <label htmlFor="b2g-cargo" className="form-label">
                        Cargo / Função
                      </label>
                      <input
                        id="b2g-cargo"
                        type="text"
                        className="form-input"
                        placeholder="Ex.: Secretário de Administração"
                        value={cargoContato}
                        disabled={isBusy}
                        onChange={(e) => setCargoContato(e.target.value)}
                      />
                    </div>

                    <div className="form-field col-7">
                      <label htmlFor="b2g-email" className="form-label">
                        E-mail Institucional *
                      </label>
                      <input
                        id="b2g-email"
                        type="email"
                        required
                        className="form-input"
                        placeholder="nome@orgao.gov.br"
                        value={email}
                        disabled={isBusy}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>

                    <div className="form-field col-5">
                      <label htmlFor="b2g-tel" className="form-label">
                        Telefone / WhatsApp *
                      </label>
                      <input
                        id="b2g-tel"
                        type="text"
                        required
                        className="form-input"
                        placeholder="(86) 99999-0000"
                        value={telefone}
                        disabled={isBusy}
                        onChange={(e) => setTelefone(e.target.value)}
                      />
                    </div>

                    <div className="form-field col-12">
                      <label htmlFor="b2g-escopo" className="form-label">
                        Resumo da Demanda (Tipo de Certame, Cargos ou Estimativa de Inscritos) *
                      </label>
                      <textarea
                        id="b2g-escopo"
                        rows={3}
                        required
                        className="form-input"
                        placeholder="Descreva brevemente a necessidade do órgão para prepararmos o atendimento técnico..."
                        value={escopoDemanda}
                        disabled={isBusy}
                        onChange={(e) => setEscopoDemanda(e.target.value)}
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: "0.65rem",
                      marginTop: "1rem",
                    }}
                  >
                    <button
                      type="button"
                      className="btn-outline-brand"
                      disabled={isBusy}
                      onClick={() => setModalOpen(false)}
                    >
                      Cancelar
                    </button>
                    <AsyncActionButton
                      type="submit"
                      className="btn-solid-brand"
                      anyBusy={isBusy}
                      loading={isActionBusy("enviar-proposta-b2g")}
                      loadingLabel="Enviando solicitação..."
                    >
                      Enviar Solicitação Institucional
                    </AsyncActionButton>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
