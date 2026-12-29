"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import ConfirmActionModal from "@/components/ConfirmActionModal";
import CertameSaveStatusBar from "@/components/CertameSaveStatusBar";
import CronogramaStageCard from "@/components/CronogramaStageCard";
import PdfUploadStatusBar from "@/components/PdfUploadStatusBar";
import SuspendedNotice from "@/components/SuspendedNotice";
import { AsyncActivityBus, RouteTransitionBus } from "@/domain/ui/AsyncFeedbackTracker";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import {
  CertameFormPreValidator,
  CertameSaveErrorInterpreter,
  CertameSaveProgressState,
} from "@/domain/editais/CertameSaveService";
import { DeletionConfirmationRequest } from "@/domain/editais/DeletionConfirmation";
import {
  PdfUploadClient,
  PdfUploadProgressState,
  type PdfUploadExecutionHandle,
} from "@/domain/editais/PdfUploadService";

interface OrgaoItem {
  id: string;
  nome: string;
  sigla: string;
  cnpj: string;
  uf: string;
  esfera: string;
}

interface CargoEditRow {
  codigo: string;
  nome: string;
  escolaridade: string;
  carga_horaria: string;
  remuneracao_inicial: string;
  taxa_inscricao: string;
  vagas_ac: number;
  vagas_pcd: number;
  vagas_ppp: number;
  cadastro_reserva: number;
  possui_cadastro_reserva: boolean;
  inscritos_ativos: number;
  codigo_travado: boolean;
}

interface EtapaEditRow {
  codigo_etapa: string;
  titulo: string;
  inicio_local: string;
  fim_local: string;
}

interface CertameInicial {
  id: string;
  codigo: string;
  slug: string;
  titulo: string;
  orgao_id: string;
  orgao_sigla: string;
  orgao_nome: string;
  numero_edital: string;
  modalidade_certame: string;
  status: string;
  versao_vigente: number;
  validade_meses: number;
  metodos_pagamento_aceitos: string[];
  exige_titulos_na_inscricao: boolean;
  contato_oficial_email: string;
  edital_pdf_sha256: string;
  tem_pdf_anexado: boolean;
  updated_at: string;
  cargos: {
    codigo: string;
    nome: string;
    escolaridade: string;
    carga_horaria: string;
    remuneracao_inicial: string;
    taxa_inscricao: string;
    vagas_ac: number;
    vagas_pcd: number;
    vagas_ppp: number;
    cadastro_reserva: number;
    possui_cadastro_reserva: boolean;
    inscritos_ativos: number;
  }[];
  cronograma: {
    codigo_etapa: string;
    titulo: string;
    inicio_em: string;
    fim_em: string;
  }[];
}

interface EditarEditalClientProps {
  certame: CertameInicial;
  orgaos: OrgaoItem[];
  actorId: string;
}

function isoToDatetimeLocal(iso: string): string {
  if (!iso) return "";
  return iso.slice(0, 16);
}

function datetimeLocalToSpIso(localVal: string): string {
  const trimmed = (localVal || "").trim();
  if (!trimmed) return "";
  if (trimmed.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return trimmed.length === 16 ? `${trimmed}:00-03:00` : `${trimmed}-03:00`;
}

export default function EditarEditalClient({
  certame,
  orgaos,
  actorId,
}: EditarEditalClientProps) {
  const router = useRouter();
  const ehRascunho = certame.status === "RASCUNHO";

  const [msgErro, setMsgErro] = useState("");
  const [msgInfo, setMsgInfo] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);

  function abrirAjudaEdicaoEdital() {
    setAjudaNotice(
      SystemNotice.help(
        ehRascunho
          ? "Este certame ainda está em RASCUNHO: você pode ajustar cargos, datas e PDF livremente antes da homologação."
          : `Este certame já está publicado (v${certame.versao_vigente}): toda edição gera automaticamente uma nova versão auditada sem apagar o histórico anterior.`,
        {
          title: "Como funciona a Edição Segura e o Histórico Antes/Depois",
          guidance:
            "1) Cargos que já possuem candidatos inscritos têm seu código protegido contra remoção. 2) Alterações de datas preservam a janela original na trilha de auditoria. 3) Em editais já publicados, informe o motivo da retificação/ajuste antes de salvar.",
        }
      )
    );
  }
  const [ocupado, setOcupado] = useState(false);
  const [saveState, setSaveState] = useState<CertameSaveProgressState>(() =>
    CertameSaveProgressState.idle()
  );
  const saveFeedbackRef = useRef<HTMLDivElement | null>(null);
  const [uploadPdfState, setUploadPdfState] = useState<PdfUploadProgressState>(() =>
    PdfUploadProgressState.idle()
  );
  const substituirPdfInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadRef = useRef<
    PdfUploadExecutionHandle<{ pdf_sha256: string; nome_arquivo: string; paginas: number }> | null
  >(null);
  const activeBusTokensRef = useRef<Set<string>>(new Set());

  function beginGlobalProcessing(label: string): string {
    const token = AsyncActivityBus.begin(label);
    activeBusTokensRef.current.add(token);
    return token;
  }

  function endGlobalProcessing(token: string) {
    activeBusTokensRef.current.delete(token);
    AsyncActivityBus.end(token);
  }

  useEffect(() => {
    const tokens = activeBusTokensRef.current;
    return () => {
      tokens.forEach((t) => AsyncActivityBus.end(t));
      tokens.clear();
    };
  }, []);
  const [confirmacaoPendente, setConfirmacaoPendente] =
    useState<DeletionConfirmationRequest | null>(null);

  const [mostrarSplitPdf, setMostrarSplitPdf] = useState(Boolean(certame.edital_pdf_sha256));
  const [orgaoId, setOrgaoId] = useState(certame.orgao_id);
  const [titulo, setTitulo] = useState(certame.titulo);
  const [numeroEdital, setNumeroEdital] = useState(certame.numero_edital);
  const [modalidadeCertame, setModalidadeCertame] = useState(certame.modalidade_certame);
  const [validadeMeses, setValidadeMeses] = useState(certame.validade_meses);
  const [contatoEmail, setContatoEmail] = useState(certame.contato_oficial_email || "");
  const [aceitaBoleto, setAceitaBoleto] = useState(
    certame.metodos_pagamento_aceitos.includes("BOLETO")
  );
  const [aceitaPix, setAceitaPix] = useState(certame.metodos_pagamento_aceitos.includes("PIX"));
  const [aceitaGru, setAceitaGru] = useState(certame.metodos_pagamento_aceitos.includes("GRU"));
  const [exigeTitulosInscricao, setExigeTitulosInscricao] = useState(
    certame.exige_titulos_na_inscricao
  );
  const [pdfSha256, setPdfSha256] = useState(certame.edital_pdf_sha256 || "");
  const [motivoEdicao, setMotivoEdicao] = useState("");

  const [cargos, setCargos] = useState<CargoEditRow[]>(
    certame.cargos.map((cg) => ({
      codigo: cg.codigo,
      nome: cg.nome,
      escolaridade: cg.escolaridade,
      carga_horaria: cg.carga_horaria,
      remuneracao_inicial: String(cg.remuneracao_inicial),
      taxa_inscricao: String(cg.taxa_inscricao),
      vagas_ac: cg.vagas_ac,
      vagas_pcd: cg.vagas_pcd,
      vagas_ppp: cg.vagas_ppp,
      cadastro_reserva: cg.cadastro_reserva,
      possui_cadastro_reserva: cg.possui_cadastro_reserva,
      inscritos_ativos: cg.inscritos_ativos,
      codigo_travado: cg.inscritos_ativos > 0,
    }))
  );

  const [etapas, setEtapas] = useState<EtapaEditRow[]>(
    certame.cronograma.map((et) => ({
      codigo_etapa: et.codigo_etapa,
      titulo: et.titulo,
      inicio_local: isoToDatetimeLocal(et.inicio_em),
      fim_local: isoToDatetimeLocal(et.fim_em),
    }))
  );

  const enviandoPdf = uploadPdfState.isBusy;

  async function handleSubstituirPdf(e: ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;
    inputEl.value = "";

    setMsgErro("");
    setMsgInfo("");

    let latestUploadFailure: {
      title: string;
      detail: string;
      remediationHint: string;
    } | null = null;

    const procToken = beginGlobalProcessing(`Substituindo PDF "${file.name}"...`);
    const client = new PdfUploadClient();
    const handle = client.uploadAndAnalyze<{
      pdf_sha256: string;
      nome_arquivo: string;
      paginas: number;
    }>(file, (nextState) => {
      setUploadPdfState(nextState);
      if (nextState.phase === "FAILED" && nextState.failure) {
        latestUploadFailure = nextState.failure;
      }
    });
    activeUploadRef.current = handle;

    try {
      const data = await handle.promise;
      setPdfSha256(data.pdf_sha256);
      setMostrarSplitPdf(true);
      const resumo =
        `Novo PDF carregado (${data.nome_arquivo} • ${data.paginas} págs.) e SHA-256 atualizado! ` +
        `Os cargos e datas atuais foram preservados para não sobrescrever ajustes manuais.`;
      setUploadPdfState(PdfUploadProgressState.completed(file.name, file.size, resumo));
      setMsgInfo(resumo);
    } catch {
      if (latestUploadFailure) {
        const fail: { title: string; detail: string; remediationHint: string } =
          latestUploadFailure;
        setAjudaNotice(null);
        setMsgErro(`${fail.title}: ${fail.detail} (${fail.remediationHint})`);
      }
    } finally {
      endGlobalProcessing(procToken);
      activeUploadRef.current = null;
    }
  }

  function cancelarSubstituicaoPdf() {
    activeUploadRef.current?.abort();
    activeUploadRef.current = null;
  }

  function reabrirSubstituirPdf() {
    if (substituirPdfInputRef.current && !enviandoPdf) {
      substituirPdfInputRef.current.value = "";
      substituirPdfInputRef.current.click();
    }
  }

  function atualizarCargo<K extends keyof CargoEditRow>(
    idx: number,
    campo: K,
    valor: CargoEditRow[K]
  ) {
    setCargos((prev) => prev.map((item, i) => (i === idx ? { ...item, [campo]: valor } : item)));
  }

  function adicionarCargo() {
    const nextNum = String(cargos.length + 1).padStart(2, "0");
    const modelo = cargos[cargos.length - 1];
    setCargos((prev) => [
      ...prev,
      {
        codigo: `CARGO-${nextNum}`,
        nome: "",
        escolaridade: modelo?.escolaridade || "Ensino Superior Completo",
        carga_horaria: modelo?.carga_horaria || "20h",
        remuneracao_inicial: modelo?.remuneracao_inicial || "2433.89",
        taxa_inscricao: modelo?.taxa_inscricao || "100.00",
        vagas_ac: 1,
        vagas_pcd: 0,
        vagas_ppp: 0,
        cadastro_reserva: 10,
        possui_cadastro_reserva: true,
        inscritos_ativos: 0,
        codigo_travado: false,
      },
    ]);
  }

  function solicitarArquivamentoCargo(idx: number) {
    if (cargos.length <= 1) return;
    const alvo = cargos[idx];
    if (!alvo || alvo.inscritos_ativos > 0) return;
    setConfirmacaoPendente(
      DeletionConfirmationRequest.forCargo(alvo, idx, "Arquivar", () => {
        setCargos((prev) => prev.filter((_, i) => i !== idx));
      })
    );
  }

  function atualizarEtapa<K extends keyof EtapaEditRow>(
    idx: number,
    campo: K,
    valor: EtapaEditRow[K]
  ) {
    setEtapas((prev) => prev.map((item, i) => (i === idx ? { ...item, [campo]: valor } : item)));
  }

  function adicionarEtapa() {
    const nextIdx = String(etapas.length + 1).padStart(2, "0");
    setEtapas((prev) => [
      ...prev,
      {
        codigo_etapa: `ETAPA_${nextIdx}`,
        titulo: "",
        inicio_local: prev[prev.length - 1]?.inicio_local || "2027-01-10T00:00",
        fim_local: prev[prev.length - 1]?.fim_local || "2027-01-10T23:59",
      },
    ]);
  }

  function solicitarArquivamentoEtapa(idx: number) {
    if (etapas.length <= 1) return;
    const alvo = etapas[idx];
    if (!alvo) return;
    setConfirmacaoPendente(
      DeletionConfirmationRequest.forCronogramaStage(alvo, idx, "Arquivar", () => {
        setEtapas((prev) => prev.filter((_, i) => i !== idx));
      })
    );
  }

  const [saveNoticeDismissed, setSaveNoticeDismissed] = useState(false);

  function focarBarraDeSalvamento() {
    // Mantém a posição exata da tela onde o usuário clicou (sem scroll automático);
    // o aviso aparece suspenso na viewport via SuspendedNotice.
    setSaveNoticeDismissed(false);
  }

  function pularParaCampoComErro(elementId: string) {
    const el = document.getElementById(elementId);
    if (!el) return;
    document
      .querySelectorAll(".field-error-spotlight")
      .forEach((node) => node.classList.remove("field-error-spotlight"));

    const cardContainer = el.closest(".editable-item-card") as HTMLElement | null;
    const highlightTarget = cardContainer || el;
    highlightTarget.classList.add("field-error-spotlight");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    if ("focus" in el && typeof (el as HTMLElement).focus === "function") {
      window.setTimeout(() => (el as HTMLElement).focus({ preventScroll: true }), 260);
    }
    window.setTimeout(() => {
      highlightTarget.classList.remove("field-error-spotlight");
    }, 5500);
  }

  async function salvarEdicao(e: FormEvent) {
    e.preventDefault();
    setMsgErro("");
    setMsgInfo("");
    setSaveState(CertameSaveProgressState.validating());
    focarBarraDeSalvamento();

    const metodosPagamento: string[] = [];
    if (aceitaBoleto) metodosPagamento.push("BOLETO");
    if (aceitaPix) metodosPagamento.push("PIX");
    if (aceitaGru) metodosPagamento.push("GRU");

    const preValidationFailure = CertameFormPreValidator.validate({
      isEditMode: true,
      requiresJustification: !ehRascunho,
      motivoEdicao,
      hasSelectedOrgao: Boolean(orgaoId),
      showingNewOrgaoForm: false,
      numeroEdital,
      numeroElementId: "ed-num",
      titulo,
      tituloElementId: "ed-titulo",
      metodosPagamentoCount: metodosPagamento.length,
      pagamentoElementId: "ed-metodos-pagamento",
      pdfSha256,
      shaElementId: "ed-sha",
      cargos,
      etapas,
    });
    if (preValidationFailure) {
      setSaveState(CertameSaveProgressState.failed(preValidationFailure));
      focarBarraDeSalvamento();
      return;
    }

    setOcupado(true);
    setSaveState(CertameSaveProgressState.persistingCertame(cargos.length, etapas.length));
    const saveProcToken = beginGlobalProcessing("Salvando alterações do edital...");
    let redirecting = false;
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 45_000);
      let resp: Response;
      let rawText = "";
      try {
        resp = await fetch(
          `/api/gestao/proxy/editais/certames/${encodeURIComponent(certame.codigo)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              orgao_id: orgaoId,
              titulo,
              numero_edital: numeroEdital,
              modalidade_certame: modalidadeCertame,
              validade_meses: validadeMeses,
              metodos_pagamento_aceitos: metodosPagamento,
              exige_titulos_na_inscricao: exigeTitulosInscricao,
              contato_oficial_email: contatoEmail,
              edital_pdf_sha256: pdfSha256,
              motivo: motivoEdicao,
              expected_updated_at: certame.updated_at,
              cargos: cargos.map((cg) => ({
                codigo: cg.codigo,
                nome: cg.nome,
                escolaridade: cg.escolaridade,
                carga_horaria: cg.carga_horaria,
                remuneracao_inicial: cg.remuneracao_inicial,
                taxa_inscricao: cg.taxa_inscricao,
                vagas_ac: cg.vagas_ac,
                vagas_pcd: cg.vagas_pcd,
                vagas_ppp: cg.vagas_ppp,
                cadastro_reserva: cg.cadastro_reserva,
                possui_cadastro_reserva: cg.possui_cadastro_reserva,
              })),
              etapas_cronograma: etapas.map((et) => ({
                codigo_etapa: et.codigo_etapa,
                titulo: et.titulo,
                inicio_em: datetimeLocalToSpIso(et.inicio_local),
                fim_em: datetimeLocalToSpIso(et.fim_local),
              })),
            }),
          }
        );
        rawText = await resp.text();
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (!resp.ok) {
        const httpFail = CertameSaveErrorInterpreter.fromHttpResponse(
          resp.status,
          rawText,
          etapas,
          true
        );
        setSaveState(CertameSaveProgressState.failed(httpFail));
        focarBarraDeSalvamento();
        return;
      }

      const targetUrl = `/gestao/editais?editado=${encodeURIComponent(certame.codigo)}`;
      redirecting = true;
      setSaveState(CertameSaveProgressState.redirecting(certame.codigo));
      RouteTransitionBus.beginTo(
        targetUrl,
        window.location.pathname,
        window.location.search,
        window.location.origin
      );
      endGlobalProcessing(saveProcToken);
      router.push(targetUrl);
      router.refresh();
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === "AbortError";
      const netFail = CertameSaveErrorInterpreter.fromNetworkOrTimeout(isTimeout);
      setSaveState(CertameSaveProgressState.failed(netFail));
      focarBarraDeSalvamento();
    } finally {
      if (!redirecting) {
        endGlobalProcessing(saveProcToken);
      }
      setOcupado(false);
    }
  }

  const totalAc = cargos.reduce((acc, c) => acc + Number(c.vagas_ac || 0), 0);
  const totalPcd = cargos.reduce((acc, c) => acc + Number(c.vagas_pcd || 0), 0);
  const totalPpp = cargos.reduce((acc, c) => acc + Number(c.vagas_ppp || 0), 0);
  const totalImediatas = totalAc + totalPcd + totalPpp;

  return (
    <div>
      <ConfirmActionModal
        request={confirmacaoPendente}
        onCancel={() => setConfirmacaoPendente(null)}
        onConfirmed={() => setConfirmacaoPendente(null)}
      />

      <SuspendedNotice
        notice={
          saveState.phase === "FAILED" && saveState.failure && !saveNoticeDismissed
            ? SystemNotice.error(saveState.failure.detail, {
                title: `Não foi possível salvar a edição: ${saveState.headline}`,
                guidance: saveState.failure.hint,
                targetFieldLabel: saveState.failure.targetFieldLabel,
                secondaryAction: saveState.failure.targetElementId
                  ? {
                      label: "↑ Ir Direto para o Campo com Erro",
                      onClick: () => pularParaCampoComErro(saveState.failure!.targetElementId!),
                    }
                  : saveState.failure.httpStatus === 401
                    ? {
                        label: "Renovar Sessão em Nova Aba",
                        href: "/gestao/login",
                        externalNewTab: true,
                      }
                    : undefined,
              })
            : SystemNotice.fromErrorOrSuccess({
                error: msgErro,
                success: msgInfo,
                errorOptions: {
                  title: "Não foi possível atualizar o edital",
                },
                successOptions: {
                  title: "Documento do edital atualizado",
                },
              }) || ajudaNotice
        }
        onDismiss={() => {
          if (saveState.phase === "FAILED") {
            setSaveNoticeDismissed(true);
            setSaveState(CertameSaveProgressState.idle());
          }
          setMsgErro("");
          setMsgInfo("");
          setAjudaNotice(null);
        }}
      />

      {!ehRascunho ? (
        <div
          className="card"
          style={{
            borderLeft: "4px solid #d97706",
            background: "#fffbeb",
          }}
          role="note"
        >
          <strong style={{ color: "#92400e" }}>
            Proteção de Integridade Ativa (Edital {certame.status} — Versão atual v
            {certame.versao_vigente}):
          </strong>
          <p style={{ margin: "0.35rem 0 0", color: "#78350f", fontSize: "0.92rem" }}>
            Ao salvar qualquer alteração normativa, o sistema incrementará automaticamente a versão
            vigente para <strong>v{certame.versao_vigente + 1}</strong>, preservará o PDF e as
            janelas históricas anteriores (sem <em>hard delete</em>), bloqueará remoção de cargos
            que já possuam candidatos inscritos e gravará o comparativo completo{" "}
            <strong>Antes → Depois</strong> em nome de <code>{actorId}</code>.
          </p>
        </div>
      ) : null}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            pdfSha256 && mostrarSplitPdf ? "minmax(340px, 5fr) minmax(420px, 7fr)" : "1fr",
          gap: "1.25rem",
          alignItems: "start",
        }}
      >
        {pdfSha256 && mostrarSplitPdf ? (
          <aside
            className="card"
            aria-label="Visualização lado a lado do PDF do Edital"
            style={{ position: "sticky", top: "1rem" }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.5rem",
                marginBottom: "0.5rem",
              }}
            >
              <strong>PDF Oficial Anexado ({certame.codigo})</strong>
              <button
                type="button"
                className="btn-outline-brand"
                onClick={() => setMostrarSplitPdf(false)}
              >
                Ocultar PDF
              </button>
            </div>
            <iframe
              title={`PDF Oficial do Edital ${certame.codigo}`}
              src={`/api/gestao/editais/pdf/${encodeURIComponent(pdfSha256)}`}
              style={{
                width: "100%",
                height: "760px",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
              }}
            />
          </aside>
        ) : null}

        <form
          className="card"
          noValidate
          onSubmit={salvarEdicao}
          aria-labelledby="form-editar-heading"
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.6rem",
              marginBottom: "1rem",
            }}
          >
            <h2 id="form-editar-heading" style={{ margin: 0 }}>
              Dados do Certame, Cargos e Cronograma
            </h2>

            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
              <button
                type="button"
                className="btn-help-inline"
                onClick={abrirAjudaEdicaoEdital}
              >
                <span className="btn-help-badge" aria-hidden="true">
                  ?
                </span>
                <span>Ajuda sobre edição</span>
              </button>

              {pdfSha256 && !mostrarSplitPdf ? (
                <button
                  type="button"
                  className="btn-outline-brand"
                  onClick={() => setMostrarSplitPdf(true)}
                >
                  Abrir PDF Lado a Lado
                </button>
              ) : null}

              <label
                className="btn-outline-brand"
                style={{
                  cursor: enviandoPdf ? "wait" : "pointer",
                  display: "inline-block",
                  opacity: enviandoPdf ? 0.78 : 1,
                }}
              >
                {enviandoPdf
                  ? `Validando PDF (${uploadPdfState.percent}%)...`
                  : "Substituir PDF Oficial (.pdf)"}
                <input
                  ref={substituirPdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={enviandoPdf}
                  onChange={handleSubstituirPdf}
                  style={{ display: "none" }}
                />
              </label>
            </div>
          </div>

          <div style={{ marginBottom: uploadPdfState.phase !== "IDLE" ? "1.25rem" : 0 }}>
            <PdfUploadStatusBar
              state={uploadPdfState}
              onCancel={cancelarSubstituicaoPdf}
              onRetryPickFile={reabrirSubstituirPdf}
              onDismiss={() => setUploadPdfState(PdfUploadProgressState.idle())}
            />
          </div>

          {/* Bloco 1: Justificativa da Edição */}
          <div
            style={{
              background: "var(--bg-alt, #f8fafc)",
              border: "1px solid var(--border)",
              padding: "1rem",
              borderRadius: "8px",
              marginBottom: "1.25rem",
            }}
          >
            <label htmlFor="ed-motivo" className="form-label">
              Motivo / Fundamentação da Edição {ehRascunho ? "(recomendado)" : "* (obrigatório)"}
            </label>
            <input
              id="ed-motivo"
              type="text"
              required={!ehRascunho}
              minLength={ehRascunho ? undefined : 10}
              className="form-input"
              value={motivoEdicao}
              onChange={(e) => setMotivoEdicao(e.target.value)}
              placeholder={
                ehRascunho
                  ? "Ex.: Correção de requisito acadêmico do Cargo PROF-02 antes da homologação"
                  : "Ex.: Retificação nº 01 — Prorrogação do prazo de inscrições conforme publicação oficial"
              }
            />
            <p className="form-hint">
              Registrado permanentemente no Histórico de Edições com seu usuário (
              <code>{actorId}</code>), data/hora do servidor e hash <code>HMAC-SHA256</code>.
            </p>
          </div>

          {/* Bloco 2: Metadados do Certame */}
          <h3 style={{ marginTop: 0 }}>1. Identificação e Regras Gerais</h3>
          <div className="form-grid-12">
            <div className="form-field col-6">
              <label htmlFor="ed-orgao" className="form-label">
                Órgão Contratante *
              </label>
              <select
                id="ed-orgao"
                className="form-select"
                value={orgaoId}
                onChange={(e) => setOrgaoId(e.target.value)}
              >
                {orgaos.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.sigla} — {o.nome}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field col-3">
              <label htmlFor="ed-num" className="form-label">
                Nº do Edital *
              </label>
              <input
                id="ed-num"
                type="text"
                required
                className="form-input"
                value={numeroEdital}
                onChange={(e) => setNumeroEdital(e.target.value)}
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="ed-validade" className="form-label">
                Validade (meses) *
              </label>
              <input
                id="ed-validade"
                type="number"
                min={1}
                max={60}
                required
                className="form-input"
                value={validadeMeses}
                onChange={(e) => setValidadeMeses(Number(e.target.value))}
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="ed-titulo" className="form-label">
                Título Oficial do Concurso / Seletivo *
              </label>
              <input
                id="ed-titulo"
                type="text"
                required
                className="form-input"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
              />
            </div>

            <div className="form-field col-5">
              <label htmlFor="ed-modalidade" className="form-label">
                Modalidade Jurídica *
              </label>
              <select
                id="ed-modalidade"
                className="form-select"
                value={modalidadeCertame}
                onChange={(e) => setModalidadeCertame(e.target.value)}
              >
                <option value="PROCESSO_SELETIVO_SIMPLIFICADO">
                  Processo Seletivo Simplificado
                </option>
                <option value="CONCURSO_PUBLICO">Concurso Público Efetivo</option>
              </select>
            </div>

            <div className="form-field col-7">
              <label htmlFor="ed-email" className="form-label">
                E-mail Oficial de Atendimento / Recursos
              </label>
              <input
                id="ed-email"
                type="email"
                className="form-input"
                value={contatoEmail}
                onChange={(e) => setContatoEmail(e.target.value)}
              />
            </div>

            <div id="ed-metodos-pagamento" tabIndex={-1} className="form-field col-12">
              <span className="form-label">Meios de Pagamento Permitidos pelo Edital *</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "1.25rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <input
                    type="checkbox"
                    checked={aceitaBoleto}
                    onChange={(e) => setAceitaBoleto(e.target.checked)}
                  />
                  Boleto Bancário Registrado
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <input
                    type="checkbox"
                    checked={aceitaPix}
                    onChange={(e) => setAceitaPix(e.target.checked)}
                  />
                  PIX Cobrança
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <input
                    type="checkbox"
                    checked={aceitaGru}
                    onChange={(e) => setAceitaGru(e.target.checked)}
                  />
                  GRU / PagTesouro
                </label>
              </div>
            </div>

            <div className="form-field col-12">
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <input
                  type="checkbox"
                  checked={exigeTitulosInscricao}
                  onChange={(e) => setExigeTitulosInscricao(e.target.checked)}
                />
                <strong>Exigir upload de PDF único da Prova de Títulos no ato da inscrição</strong>
              </label>
            </div>

            <div className="form-field col-12">
              <label htmlFor="ed-sha" className="form-label">
                Hash SHA-256 do PDF Oficial Vigente *
              </label>
              <input
                id="ed-sha"
                type="text"
                required
                minLength={64}
                maxLength={64}
                className="form-input"
                value={pdfSha256}
                onChange={(e) => setPdfSha256(e.target.value.trim().toLowerCase())}
              />
            </div>
          </div>

          {/* Bloco 3: Cargos */}
          <hr style={{ margin: "1.5rem 0", borderColor: "#e2e8f0" }} />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem",
              marginBottom: "0.75rem",
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>
                2. Quadro de Cargos, Vagas, Cotas e Taxas ({cargos.length} cargo(s))
              </h3>
              <div className="form-hint">
                Total imediato: <strong>{totalImediatas} vagas</strong> ({totalAc} AC • {totalPcd}{" "}
                PcD • {totalPpp} PPP) + CR
              </div>
            </div>
            <button type="button" className="btn-outline-brand" onClick={adicionarCargo}>
              + Adicionar Cargo
            </button>
          </div>

          {cargos.map((cg, idx) => (
            <div key={idx} className="editable-item-card">
              <div className="editable-item-header">
                <strong>
                  Cargo #{idx + 1} — <code>{cg.codigo || "NOVO"}</code> (
                  {cg.vagas_ac + cg.vagas_pcd + cg.vagas_ppp} vagas imediatas)
                </strong>

                {cg.inscritos_ativos > 0 ? (
                  <span className="badge-status">
                    Protegido ({cg.inscritos_ativos} inscrição(ões) ativa(s))
                  </span>
                ) : cargos.length > 1 ? (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    onClick={() => solicitarArquivamentoCargo(idx)}
                  >
                    ✕ Arquivar Cargo
                  </button>
                ) : null}
              </div>

              <div className="form-grid-12">
                <div className="form-field col-3">
                  <label htmlFor={`cargo-cod-${idx}`} className="form-label">
                    Código *
                  </label>
                  <input
                    id={`cargo-cod-${idx}`}
                    type="text"
                    required
                    readOnly={cg.codigo_travado}
                    title={
                      cg.codigo_travado
                        ? "Código bloqueado porque já existem candidatos inscritos neste cargo"
                        : undefined
                    }
                    className="form-input"
                    style={cg.codigo_travado ? { background: "#f1f5f9" } : undefined}
                    value={cg.codigo}
                    onChange={(e) => atualizarCargo(idx, "codigo", e.target.value.toUpperCase())}
                  />
                </div>
                <div className="form-field col-7">
                  <label htmlFor={`cargo-nome-${idx}`} className="form-label">
                    Denominação do Cargo *
                  </label>
                  <input
                    id={`cargo-nome-${idx}`}
                    type="text"
                    required
                    className="form-input"
                    value={cg.nome}
                    onChange={(e) => atualizarCargo(idx, "nome", e.target.value)}
                  />
                </div>
                <div className="form-field col-2">
                  <label htmlFor={`cargo-jorn-${idx}`} className="form-label">
                    Jornada *
                  </label>
                  <input
                    id={`cargo-jorn-${idx}`}
                    type="text"
                    required
                    className="form-input"
                    value={cg.carga_horaria}
                    onChange={(e) => atualizarCargo(idx, "carga_horaria", e.target.value)}
                  />
                </div>

                <div className="form-field col-12">
                  <label htmlFor={`cargo-esc-${idx}`} className="form-label">
                    Escolaridade / Requisitos Mínimos *
                  </label>
                  <input
                    id={`cargo-esc-${idx}`}
                    type="text"
                    required
                    className="form-input"
                    value={cg.escolaridade}
                    onChange={(e) => atualizarCargo(idx, "escolaridade", e.target.value)}
                  />
                </div>

                <div className="form-field col-3">
                  <label htmlFor={`cargo-rem-${idx}`} className="form-label">
                    Vencimento (R$) *
                  </label>
                  <input
                    id={`cargo-rem-${idx}`}
                    type="text"
                    required
                    className="form-input"
                    value={cg.remuneracao_inicial}
                    onChange={(e) => atualizarCargo(idx, "remuneracao_inicial", e.target.value)}
                  />
                </div>
                <div className="form-field col-3">
                  <label htmlFor={`cargo-taxa-${idx}`} className="form-label">
                    Taxa (R$) *
                  </label>
                  <input
                    id={`cargo-taxa-${idx}`}
                    type="text"
                    required
                    className="form-input"
                    value={cg.taxa_inscricao}
                    onChange={(e) => atualizarCargo(idx, "taxa_inscricao", e.target.value)}
                  />
                </div>
                <div className="form-field col-2">
                  <label className="form-label">Vagas AC</label>
                  <input
                    type="number"
                    min={0}
                    className="form-input"
                    value={cg.vagas_ac}
                    onChange={(e) => atualizarCargo(idx, "vagas_ac", Number(e.target.value))}
                  />
                </div>
                <div className="form-field col-2">
                  <label className="form-label">Vagas PcD</label>
                  <input
                    type="number"
                    min={0}
                    className="form-input"
                    value={cg.vagas_pcd}
                    onChange={(e) => atualizarCargo(idx, "vagas_pcd", Number(e.target.value))}
                  />
                </div>
                <div className="form-field col-2">
                  <label className="form-label">Vagas PPP</label>
                  <input
                    type="number"
                    min={0}
                    className="form-input"
                    value={cg.vagas_ppp}
                    onChange={(e) => atualizarCargo(idx, "vagas_ppp", Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
          ))}

          {/* Bloco 4: Cronograma */}
          <hr style={{ margin: "1.5rem 0", borderColor: "#e2e8f0" }} />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem",
              marginBottom: "0.75rem",
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>
                3. Cronograma Físico Oficial ({etapas.length} etapa(s) — America/Sao_Paulo)
              </h3>
              <div className="form-hint">
                Alterações de datas preservam a janela original vinculada via{" "}
                <code>superseded_by</code>.
              </div>
            </div>
            <button type="button" className="btn-outline-brand" onClick={adicionarEtapa}>
              + Adicionar Etapa
            </button>
          </div>

          {etapas.map((et, idx) => (
            <CronogramaStageCard
              key={idx}
              index={idx}
              etapa={et}
              canRemove={etapas.length > 1}
              actionVerb="Arquivar"
              onFieldChange={atualizarEtapa}
              onRequestRemove={solicitarArquivamentoEtapa}
            />
          ))}

          <div ref={saveFeedbackRef}>
            <CertameSaveStatusBar
              state={saveState}
              onJumpToField={pularParaCampoComErro}
              onDismiss={() => setSaveState(CertameSaveProgressState.idle())}
            />
          </div>

          <div className="form-actions-bar" style={{ marginTop: "1rem" }}>
            <button
              type="submit"
              className="btn-solid-brand"
              disabled={ocupado || saveState.isBusy}
              style={{
                cursor: ocupado || saveState.isBusy ? "wait" : "pointer",
                opacity: ocupado || saveState.isBusy ? 0.82 : 1,
              }}
            >
              {saveState.phase === "REDIRECTING"
                ? "✓ Alterações Salvas! Abrindo Lista..."
                : ocupado || saveState.isBusy
                  ? `Salvando Alterações (${saveState.percent}%)...`
                  : ehRascunho
                    ? "Salvar Alterações do Rascunho e Registrar Histórico"
                    : `Salvar Nova Versão (v${certame.versao_vigente + 1}) e Registrar Histórico`}
            </button>
            <Link href="/gestao/editais" className="btn-outline-brand">
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
