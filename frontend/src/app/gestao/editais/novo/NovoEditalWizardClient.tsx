"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ChangeEvent, FormEvent } from "react";
import ConfirmActionModal from "@/components/ConfirmActionModal";
import CertameSaveStatusBar from "@/components/CertameSaveStatusBar";
import CronogramaStageCard from "@/components/CronogramaStageCard";
import InlineSpinner from "@/components/InlineSpinner";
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

interface CargoRowDraft {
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
}

interface EtapaRowDraft {
  codigo_etapa: string;
  titulo: string;
  inicio_local: string;
  fim_local: string;
}

interface AnalisePdfResponse {
  pdf_sha256: string;
  nome_arquivo: string;
  tamanho_bytes: number;
  paginas: number;
  orgao_existente_id: string;
  sugestao_orgao: {
    nome: string;
    sigla: string;
    cnpj: string;
    uf: string;
    esfera: string;
  };
  codigo_sugerido: string;
  numero_edital: string;
  titulo_sugerido: string;
  modalidade_certame: string;
  validade_meses: number;
  metodos_pagamento_aceitos: string[];
  exige_titulos_na_inscricao: boolean;
  contato_oficial_email: string;
  sugestao_cargos: {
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
  }[];
  sugestao_cronograma: {
    codigo_etapa: string;
    titulo: string;
    inicio_em: string;
    fim_em: string;
  }[];
  alertas: string[];
}

interface NovoEditalWizardClientProps {
  orgaos: OrgaoItem[];
  actorId: string;
}

function formatCnpjMask(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "").slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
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

function defaultWindowDraft(): EtapaRowDraft[] {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const end = new Date(now.getTime() + 15 * 86400 * 1000);
  const ye = end.getFullYear();
  const me = String(end.getMonth() + 1).padStart(2, "0");
  const de = String(end.getDate()).padStart(2, "0");
  return [
    {
      codigo_etapa: "INSCRICAO",
      titulo: "Período de Inscrições e Envio de Documentos",
      inicio_local: `${y}-${m}-${d}T00:00`,
      fim_local: `${ye}-${me}-${de}T23:59`,
    },
  ];
}

export default function NovoEditalWizardClient({
  orgaos: initialOrgaos,
  actorId,
}: NovoEditalWizardClientProps) {
  const router = useRouter();

  const [listaOrgaos, setListaOrgaos] = useState<OrgaoItem[]>(initialOrgaos);
  const [msgSucesso, setMsgSucesso] = useState("");
  const [msgErro, setMsgErro] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);

  function abrirAjudaCadastroPdf() {
    setAjudaNotice(
      SystemNotice.help(
        "O cadastro parte do PDF oficial enviado pelo órgão público para agilizar a configuração e evitar erros de digitação.",
        {
          title: "Como cadastrar um Novo Edital a partir do PDF",
          guidance:
            "1) Clique em 'Selecionar PDF do Órgão (.pdf)' para extrair automaticamente cargos, vagas, taxas, cronograma e o código SHA-256. 2) Confira os dados lado a lado com o PDF (e confirme o Órgão Contratante caso seja novo). 3) Clique em 'Salvar Rascunho' no final da página para disponibilizar o certame para homologação.",
        }
      )
    );
  }
  const [ocupado, setOcupado] = useState(false);
  const [cadastrandoOrgao, setCadastrandoOrgao] = useState(false);
  const [isRefreshingOrgao, startOrgaoTransition] = useTransition();
  const pendingOrgaoRefreshTokenRef = useRef<string | null>(null);
  const orgaoTransitionEnteredRef = useRef(false);
  const [saveState, setSaveState] = useState<CertameSaveProgressState>(() =>
    CertameSaveProgressState.idle()
  );
  const saveFeedbackRef = useRef<HTMLDivElement | null>(null);
  const [uploadPdfState, setUploadPdfState] = useState<PdfUploadProgressState>(() =>
    PdfUploadProgressState.idle()
  );
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadRef = useRef<PdfUploadExecutionHandle<AnalisePdfResponse> | null>(null);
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

  useEffect(() => {
    if (!pendingOrgaoRefreshTokenRef.current) {
      orgaoTransitionEnteredRef.current = false;
      return;
    }
    if (isRefreshingOrgao) {
      orgaoTransitionEnteredRef.current = true;
      return;
    }
    if (orgaoTransitionEnteredRef.current) {
      orgaoTransitionEnteredRef.current = false;
      const tokenToRelease = pendingOrgaoRefreshTokenRef.current;
      pendingOrgaoRefreshTokenRef.current = null;
      activeBusTokensRef.current.delete(tokenToRelease);
      AsyncActivityBus.end(tokenToRelease);
      setOcupado(false);
      setCadastrandoOrgao(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (pendingOrgaoRefreshTokenRef.current && !orgaoTransitionEnteredRef.current) {
        const tokenToRelease = pendingOrgaoRefreshTokenRef.current;
        pendingOrgaoRefreshTokenRef.current = null;
        activeBusTokensRef.current.delete(tokenToRelease);
        AsyncActivityBus.end(tokenToRelease);
        setOcupado(false);
        setCadastrandoOrgao(false);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isRefreshingOrgao]);
  const [confirmacaoPendente, setConfirmacaoPendente] =
    useState<DeletionConfirmationRequest | null>(null);

  const [pdfPreviewSha, setPdfPreviewSha] = useState("");
  const [pdfPreviewLabel, setPdfPreviewLabel] = useState("");
  const [mostrarSplitPdf, setMostrarSplitPdf] = useState(true);
  const [resumoExtracao, setResumoExtracao] = useState<{
    nomeArquivo: string;
    paginas: number;
    tamanhoKb: number;
    alertas: string[];
  } | null>(null);

  const [mostrarNovoOrgao, setMostrarNovoOrgao] = useState(initialOrgaos.length === 0);
  const [novoOrgNome, setNovoOrgNome] = useState("");
  const [novoOrgSigla, setNovoOrgSigla] = useState("");
  const [novoOrgCnpj, setNovoOrgCnpj] = useState("");
  const [novoOrgUf, setNovoOrgUf] = useState("PI");
  const [novoOrgEsfera, setNovoOrgEsfera] = useState("MUNICIPAL");

  const [orgaoId, setOrgaoId] = useState(initialOrgaos[0]?.id || "");
  const [codigo, setCodigo] = useState("");
  const [titulo, setTitulo] = useState("");
  const [numeroEdital, setNumeroEdital] = useState("001/2026");
  const [modalidadeCertame, setModalidadeCertame] = useState("PROCESSO_SELETIVO_SIMPLIFICADO");
  const [validadeMeses, setValidadeMeses] = useState(12);
  const [contatoEmail, setContatoEmail] = useState("");
  const [aceitaBoleto, setAceitaBoleto] = useState(true);
  const [aceitaPix, setAceitaPix] = useState(false);
  const [aceitaGru, setAceitaGru] = useState(false);
  const [exigeTitulosInscricao, setExigeTitulosInscricao] = useState(true);
  const [pdfSha256, setPdfSha256] = useState("");

  const [cargos, setCargos] = useState<CargoRowDraft[]>([
    {
      codigo: "CARGO-01",
      nome: "",
      escolaridade: "Ensino Superior Completo",
      carga_horaria: "20h",
      remuneracao_inicial: "2433.89",
      taxa_inscricao: "100.00",
      vagas_ac: 1,
      vagas_pcd: 0,
      vagas_ppp: 0,
      cadastro_reserva: 10,
      possui_cadastro_reserva: true,
    },
  ]);
  const [etapas, setEtapas] = useState<EtapaRowDraft[]>(defaultWindowDraft);

  const analisandoPdf = uploadPdfState.isBusy;

  async function handlePdfUpload(e: ChangeEvent<HTMLInputElement>) {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    // Reset imediato permite selecionar novamente o MESMO arquivo caso ocorra erro ou cancelamento
    inputEl.value = "";

    setMsgErro("");
    setMsgSucesso("");

    let latestUploadFailure: {
      title: string;
      detail: string;
      remediationHint: string;
    } | null = null;

    const procToken = beginGlobalProcessing(`Analisando PDF "${file.name}"...`);
    const client = new PdfUploadClient();
    const handle = client.uploadAndAnalyze<AnalisePdfResponse>(file, (nextState) => {
      setUploadPdfState(nextState);
      if (nextState.phase === "FAILED" && nextState.failure) {
        latestUploadFailure = nextState.failure;
      }
    });
    activeUploadRef.current = handle;

    try {
      const data = await handle.promise;

      setPdfSha256(data.pdf_sha256);
      setPdfPreviewSha(data.pdf_sha256);
      setPdfPreviewLabel(`${data.nome_arquivo} (${data.paginas} págs.)`);
      setMostrarSplitPdf(true);
      setResumoExtracao({
        nomeArquivo: data.nome_arquivo,
        paginas: data.paginas,
        tamanhoKb: Math.max(1, Math.round(data.tamanho_bytes / 1024)),
        alertas: data.alertas || [],
      });

      setCodigo(data.codigo_sugerido);
      setNumeroEdital(data.numero_edital);
      setTitulo(data.titulo_sugerido);
      setModalidadeCertame(data.modalidade_certame);
      setValidadeMeses(data.validade_meses);
      setContatoEmail(data.contato_oficial_email || "");
      setExigeTitulosInscricao(Boolean(data.exige_titulos_na_inscricao));
      setAceitaBoleto(data.metodos_pagamento_aceitos.includes("BOLETO"));
      setAceitaPix(data.metodos_pagamento_aceitos.includes("PIX"));
      setAceitaGru(data.metodos_pagamento_aceitos.includes("GRU"));

      if (data.orgao_existente_id) {
        setOrgaoId(data.orgao_existente_id);
        setMostrarNovoOrgao(false);
      } else {
        setNovoOrgNome(data.sugestao_orgao.nome);
        setNovoOrgSigla(data.sugestao_orgao.sigla);
        setNovoOrgCnpj(formatCnpjMask(data.sugestao_orgao.cnpj));
        setNovoOrgUf(data.sugestao_orgao.uf || "PI");
        setNovoOrgEsfera(data.sugestao_orgao.esfera || "MUNICIPAL");
        setMostrarNovoOrgao(true);
      }

      if (data.sugestao_cargos && data.sugestao_cargos.length > 0) {
        setCargos(
          data.sugestao_cargos.map((cg) => ({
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
          }))
        );
      }

      if (data.sugestao_cronograma && data.sugestao_cronograma.length > 0) {
        setEtapas(
          data.sugestao_cronograma.map((et) => ({
            codigo_etapa: et.codigo_etapa,
            titulo: et.titulo,
            inicio_local: isoToDatetimeLocal(et.inicio_em),
            fim_local: isoToDatetimeLocal(et.fim_em),
          }))
        );
      }

      const resumoMsg =
        `Extraídos ${data.sugestao_cargos.length} cargo(s), ` +
        `${data.sugestao_cronograma.length} etapa(s) do cronograma e hash SHA-256 oficial (${data.paginas} páginas).`;
      setUploadPdfState(PdfUploadProgressState.completed(file.name, file.size, resumoMsg));
      setMsgSucesso(`PDF analisado com sucesso! ${resumoMsg}`);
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

  function cancelarEnvioPdf() {
    activeUploadRef.current?.abort();
    activeUploadRef.current = null;
  }

  function reabrirSeletorPdf() {
    if (pdfInputRef.current && !analisandoPdf) {
      pdfInputRef.current.value = "";
      pdfInputRef.current.click();
    }
  }

  async function cadastrarOrgaoInline() {
    setMsgErro("");
    setMsgSucesso("");
    setOcupado(true);
    setCadastrandoOrgao(true);
    const procToken = beginGlobalProcessing("Cadastrando órgão contratante...");
    let handedOffToTransition = false;
    try {
      const resp = await fetch("/api/gestao/proxy/editais/orgaos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: novoOrgNome,
          sigla: novoOrgSigla,
          cnpj: novoOrgCnpj,
          uf: novoOrgUf,
          esfera: novoOrgEsfera,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setMsgErro(data?.detail || "Não foi possível cadastrar o órgão contratante.");
        return;
      }
      const atualizado = [...listaOrgaos, data as OrgaoItem];
      setListaOrgaos(atualizado);
      setOrgaoId(data.id);
      setMostrarNovoOrgao(false);
      setMsgSucesso(`Órgão contratante ${data.sigla} (${data.nome}) cadastrado e selecionado!`);
      orgaoTransitionEnteredRef.current = false;
      pendingOrgaoRefreshTokenRef.current = procToken;
      handedOffToTransition = true;
      startOrgaoTransition(() => {
        router.refresh();
      });
    } finally {
      if (!handedOffToTransition) {
        endGlobalProcessing(procToken);
        setOcupado(false);
        setCadastrandoOrgao(false);
      }
    }
  }

  function atualizarCargo<K extends keyof CargoRowDraft>(
    idx: number,
    campo: K,
    valor: CargoRowDraft[K]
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
      },
    ]);
  }

  function solicitarRemocaoCargo(idx: number) {
    if (cargos.length <= 1) return;
    const alvo = cargos[idx];
    if (!alvo) return;
    setConfirmacaoPendente(
      DeletionConfirmationRequest.forCargo(alvo, idx, "Remover", () => {
        setCargos((prev) => prev.filter((_, i) => i !== idx));
      })
    );
  }

  function atualizarEtapa<K extends keyof EtapaRowDraft>(
    idx: number,
    campo: K,
    valor: EtapaRowDraft[K]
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

  function solicitarRemocaoEtapa(idx: number) {
    if (etapas.length <= 1) return;
    const alvo = etapas[idx];
    if (!alvo) return;
    setConfirmacaoPendente(
      DeletionConfirmationRequest.forCronogramaStage(alvo, idx, "Remover", () => {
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

  async function criarRascunho(e: FormEvent) {
    e.preventDefault();
    setMsgErro("");
    setMsgSucesso("");
    setSaveState(CertameSaveProgressState.validating());
    focarBarraDeSalvamento();

    const metodosPagamento: string[] = [];
    if (aceitaBoleto) metodosPagamento.push("BOLETO");
    if (aceitaPix) metodosPagamento.push("PIX");
    if (aceitaGru) metodosPagamento.push("GRU");

    const preValidationFailure = CertameFormPreValidator.validate({
      isEditMode: false,
      hasSelectedOrgao: Boolean(orgaoId),
      showingNewOrgaoForm: mostrarNovoOrgao,
      novoOrgNome,
      novoOrgSigla,
      novoOrgCnpj,
      codigoCertame: codigo,
      codigoElementId: "ge-codigo",
      numeroEdital,
      numeroElementId: "ge-num",
      titulo,
      tituloElementId: "ge-titulo",
      metodosPagamentoCount: metodosPagamento.length,
      pagamentoElementId: "ge-metodos-pagamento",
      pdfSha256,
      shaElementId: "ge-sha",
      cargos,
      etapas,
    });
    if (preValidationFailure) {
      setSaveState(CertameSaveProgressState.failed(preValidationFailure));
      focarBarraDeSalvamento();
      return;
    }

    setOcupado(true);
    const saveProcToken = beginGlobalProcessing("Salvando rascunho do edital...");
    let redirecting = false;
    try {
      let orgaoIdEfetivo = orgaoId;

      if (!orgaoIdEfetivo || mostrarNovoOrgao) {
        if (novoOrgNome.trim() && novoOrgSigla.trim() && novoOrgCnpj.replace(/\D/g, "").length === 14) {
          setSaveState(CertameSaveProgressState.persistingOrg(novoOrgSigla.trim().toUpperCase()));
          const orgResp = await fetch("/api/gestao/proxy/editais/orgaos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              nome: novoOrgNome,
              sigla: novoOrgSigla,
              cnpj: novoOrgCnpj,
              uf: novoOrgUf,
              esfera: novoOrgEsfera,
            }),
          });
          const orgRaw = await orgResp.text();
          if (!orgResp.ok) {
            const orgFail = CertameSaveErrorInterpreter.fromHttpResponse(
              orgResp.status,
              orgRaw,
              etapas,
              false
            );
            setSaveState(CertameSaveProgressState.failed(orgFail));
            focarBarraDeSalvamento();
            return;
          }
          const orgCreated = JSON.parse(orgRaw) as OrgaoItem;
          setListaOrgaos((prev) =>
            prev.some((o) => o.id === orgCreated.id) ? prev : [...prev, orgCreated]
          );
          setOrgaoId(orgCreated.id);
          setMostrarNovoOrgao(false);
          orgaoIdEfetivo = orgCreated.id;
        }
      }

      setSaveState(CertameSaveProgressState.persistingCertame(cargos.length, etapas.length));

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 45_000);

      let resp: Response;
      let rawText = "";
      try {
        resp = await fetch("/api/gestao/proxy/editais/certames", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            orgao_id: orgaoIdEfetivo,
            codigo,
            titulo,
            numero_edital: numeroEdital,
            modalidade_certame: modalidadeCertame,
            validade_meses: validadeMeses,
            metodos_pagamento_aceitos: metodosPagamento,
            exige_titulos_na_inscricao: exigeTitulosInscricao,
            contato_oficial_email: contatoEmail,
            edital_pdf_sha256: pdfSha256,
            cargos,
            etapas_cronograma: etapas.map((et) => ({
              codigo_etapa: et.codigo_etapa,
              titulo: et.titulo,
              inicio_em: datetimeLocalToSpIso(et.inicio_local),
              fim_em: datetimeLocalToSpIso(et.fim_local),
            })),
          }),
        });
        rawText = await resp.text();
      } finally {
        window.clearTimeout(timeoutId);
      }

      if (!resp.ok) {
        const httpFail = CertameSaveErrorInterpreter.fromHttpResponse(
          resp.status,
          rawText,
          etapas,
          false
        );
        setSaveState(CertameSaveProgressState.failed(httpFail));
        focarBarraDeSalvamento();
        return;
      }

      const data = JSON.parse(rawText) as { codigo: string };
      const targetUrl = `/gestao/editais?criado=${encodeURIComponent(data.codigo)}`;
      redirecting = true;
      setSaveState(CertameSaveProgressState.redirecting(data.codigo));
      setMsgSucesso(`Rascunho ${data.codigo} gravado com sucesso! Redirecionando para a lista...`);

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
      setCadastrandoOrgao(false);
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
                title: `Não foi possível salvar: ${saveState.headline}`,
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
                    : saveState.failure.httpStatus === 409
                      ? {
                          label: "Abrir Lista de Editais Cadastrados",
                          href: "/gestao/editais",
                        }
                      : undefined,
              })
            : SystemNotice.fromErrorOrSuccess({
                error: msgErro,
                success: msgSucesso,
                errorOptions: {
                  title: "Não foi possível concluir a operação no edital",
                },
                successOptions: {
                  title: "Etapa concluída com sucesso",
                },
              }) || ajudaNotice
        }
        onDismiss={() => {
          if (saveState.phase === "FAILED") {
            setSaveNoticeDismissed(true);
            setSaveState(CertameSaveProgressState.idle());
          }
          setMsgErro("");
          setMsgSucesso("");
          setAjudaNotice(null);
        }}
      />

      {/* Passo 1 — Upload do PDF do Órgão */}
      <div
        id="secao-upload-pdf"
        className="card"
        style={{
          border: "2px dashed #0284c7",
          background: "var(--bg-alt, #f8fafc)",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "1rem",
          }}
        >
          <div>
            <span className="section-eyebrow">Passo 1 • Pontapé Inicial da Configuração</span>
            <h2 style={{ margin: "0.2rem 0 0.35rem" }}>
              Importar PDF Oficial Recebido do Órgão Contratante
            </h2>
            <p className="form-hint" style={{ margin: 0 }}>
              Operador responsável: <code>{actorId}</code>. Selecione o arquivo <code>.pdf</code>{" "}
              enviado pela Prefeitura, Câmara ou Autarquia para pré-preencher o certame ao lado do
              documento.
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.6rem" }}>
            <button
              type="button"
              className="btn-help-inline"
              onClick={abrirAjudaCadastroPdf}
            >
              <span className="btn-help-badge" aria-hidden="true">
                ?
              </span>
              <span>Ajuda deste cadastro</span>
            </button>

            <label
              htmlFor="upload-pdf-edital"
              className="btn-solid-brand"
              style={{
                cursor: analisandoPdf ? "wait" : "pointer",
                display: "inline-block",
                opacity: analisandoPdf ? 0.78 : 1,
              }}
            >
              {analisandoPdf
                ? `Processando PDF (${uploadPdfState.percent}%)...`
                : "Selecionar PDF do Órgão (.pdf)"}
            </label>
            <input
              ref={pdfInputRef}
              id="upload-pdf-edital"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePdfUpload}
              disabled={analisandoPdf}
              style={{ display: "none" }}
            />
          </div>
        </div>

        <PdfUploadStatusBar
          state={uploadPdfState}
          onCancel={cancelarEnvioPdf}
          onRetryPickFile={reabrirSeletorPdf}
          onDismiss={() => setUploadPdfState(PdfUploadProgressState.idle())}
        />

        {resumoExtracao ? (
          <div style={{ marginTop: "1rem" }}>
            <div className="editable-item-card" style={{ marginBottom: "0.75rem" }}>
              <strong>Arquivo carregado:</strong> {resumoExtracao.nomeArquivo} (
              {resumoExtracao.paginas} páginas • {resumoExtracao.tamanhoKb} KB) •{" "}
              <strong>SHA-256 calculado:</strong> <code>{pdfSha256}</code>
            </div>

            {resumoExtracao.alertas.length > 0 ? (
              <div
                style={{
                  background: "#fffbeb",
                  border: "1px solid #f59e0b",
                  borderRadius: "8px",
                  padding: "0.85rem 1rem",
                }}
                role="region"
                aria-label="Apontamentos automáticos detectados na leitura do PDF"
              >
                <strong style={{ color: "#92400e" }}>
                  Diagnóstico Jurídico &amp; Operacional Extraído do PDF:
                </strong>
                <ul style={{ margin: "0.45rem 0 0", paddingLeft: "1.25rem", color: "#78350f" }}>
                  {resumoExtracao.alertas.map((alerta, idx) => (
                    <li key={idx} style={{ marginBottom: "0.25rem" }}>
                      {alerta}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Passo 2 — Split-View PDF + Formulário Parametrizado */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            pdfPreviewSha && mostrarSplitPdf ? "minmax(340px, 5fr) minmax(420px, 7fr)" : "1fr",
          gap: "1.25rem",
          alignItems: "start",
        }}
      >
        {pdfPreviewSha && mostrarSplitPdf ? (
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
              <strong>PDF Oficial: {pdfPreviewLabel}</strong>
              <button
                type="button"
                className="btn-outline-brand"
                onClick={() => setMostrarSplitPdf(false)}
              >
                Ocultar PDF
              </button>
            </div>
            <iframe
              title="Conferência lado a lado do Edital em PDF"
              src={`/api/gestao/editais/pdf/${encodeURIComponent(pdfPreviewSha)}`}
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
          onSubmit={criarRascunho}
          aria-labelledby="novo-edital-heading"
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem",
            }}
          >
            <h2 id="novo-edital-heading" style={{ margin: 0 }}>
              Passo 2 • Conferência e Parametrização do Certame
            </h2>
            {pdfPreviewSha && !mostrarSplitPdf ? (
              <button
                type="button"
                className="btn-outline-brand"
                onClick={() => setMostrarSplitPdf(true)}
              >
                Reabrir PDF Lado a Lado
              </button>
            ) : null}
          </div>
          <p className="form-hint" style={{ marginBottom: "1.1rem" }}>
            Ao salvar, o rascunho aparecerá imediatamente na tela{" "}
            <strong>Editais Cadastrados &amp; Homologação</strong> para aprovação.
          </p>

          {/* Órgão Contratante */}
          <div
            style={{
              background: "var(--bg-alt, #f8fafc)",
              padding: "1rem",
              borderRadius: "8px",
              marginBottom: "1.25rem",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "0.65rem",
              }}
            >
              <strong>2.1. Órgão Público Contratante</strong>
              <button
                type="button"
                className="btn-outline-brand"
                onClick={() => setMostrarNovoOrgao((v) => !v)}
              >
                {mostrarNovoOrgao ? "Usar Órgão Já Cadastrado" : "+ Novo Órgão Contratante"}
              </button>
            </div>

            {!mostrarNovoOrgao ? (
              <div className="form-field" style={{ marginBottom: 0 }}>
                <label htmlFor="ge-orgao" className="form-label">
                  Órgão Contratante Selecionado *
                </label>
                <select
                  id="ge-orgao"
                  className="form-select"
                  value={orgaoId}
                  onChange={(e) => setOrgaoId(e.target.value)}
                >
                  {listaOrgaos.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.sigla} — {o.nome} (CNPJ: {formatCnpjMask(o.cnpj)})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <p className="form-hint" style={{ marginTop: 0 }}>
                  Confirme os dados do novo órgão extraídos do cabeçalho do PDF e clique em{" "}
                  <strong>Cadastrar e Selecionar Órgão</strong>:
                </p>
                <div className="form-grid-12">
                  <div className="form-field col-8">
                    <label htmlFor="no-nome" className="form-label">
                      Nome Oficial do Órgão *
                    </label>
                    <input
                      id="no-nome"
                      type="text"
                      className="form-input"
                      value={novoOrgNome}
                      onChange={(e) => setNovoOrgNome(e.target.value)}
                      placeholder="Ex.: Prefeitura Municipal de Buriti dos Lopes"
                    />
                  </div>
                  <div className="form-field col-4">
                    <label htmlFor="no-sigla" className="form-label">
                      Sigla *
                    </label>
                    <input
                      id="no-sigla"
                      type="text"
                      className="form-input"
                      value={novoOrgSigla}
                      onChange={(e) => setNovoOrgSigla(e.target.value.toUpperCase())}
                      placeholder="Ex.: PMBL-PI"
                    />
                  </div>
                  <div className="form-field col-6">
                    <label htmlFor="no-cnpj" className="form-label">
                      CNPJ *
                    </label>
                    <input
                      id="no-cnpj"
                      type="text"
                      className="form-input"
                      value={novoOrgCnpj}
                      onChange={(e) => setNovoOrgCnpj(formatCnpjMask(e.target.value))}
                      placeholder="00.000.000/0001-00"
                    />
                  </div>
                  <div className="form-field col-2">
                    <label htmlFor="no-uf" className="form-label">
                      UF *
                    </label>
                    <input
                      id="no-uf"
                      type="text"
                      maxLength={2}
                      className="form-input"
                      value={novoOrgUf}
                      onChange={(e) => setNovoOrgUf(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="form-field col-4">
                    <label htmlFor="no-esfera" className="form-label">
                      Esfera *
                    </label>
                    <select
                      id="no-esfera"
                      className="form-select"
                      value={novoOrgEsfera}
                      onChange={(e) => setNovoOrgEsfera(e.target.value)}
                    >
                      <option value="MUNICIPAL">Municipal</option>
                      <option value="ESTADUAL">Estadual</option>
                      <option value="FEDERAL">Federal</option>
                      <option value="DISTRITAL">Distrital</option>
                    </select>
                  </div>
                </div>
                <div style={{ marginTop: "0.75rem" }}>
                  <button
                    type="button"
                    disabled={ocupado || cadastrandoOrgao || !novoOrgNome || !novoOrgSigla || !novoOrgCnpj}
                    aria-busy={cadastrandoOrgao}
                    onClick={cadastrarOrgaoInline}
                    className="btn-solid-brand async-action-btn"
                  >
                    {cadastrandoOrgao ? (
                      <>
                        <InlineSpinner size={15} />
                        <span>Cadastrando e vinculando órgão...</span>
                      </>
                    ) : (
                      "Cadastrar e Selecionar Órgão"
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Identificação Normativa */}
          <h3 style={{ marginTop: 0 }}>2.2. Identificação Normativa e Regras de Inscrição</h3>
          <div className="form-grid-12">
            <div className="form-field col-4">
              <label htmlFor="ge-codigo" className="form-label">
                Código Único do Certame *
              </label>
              <input
                id="ge-codigo"
                type="text"
                required
                className="form-input"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                placeholder="Ex.: PMBL-003-2027"
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="ge-num" className="form-label">
                Nº do Edital *
              </label>
              <input
                id="ge-num"
                type="text"
                required
                className="form-input"
                value={numeroEdital}
                onChange={(e) => setNumeroEdital(e.target.value)}
                placeholder="Ex.: 003/2027"
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="ge-modalidade" className="form-label">
                Modalidade Jurídica *
              </label>
              <select
                id="ge-modalidade"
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

            <div className="form-field col-12">
              <label htmlFor="ge-titulo" className="form-label">
                Título Oficial do Concurso / Seletivo *
              </label>
              <input
                id="ge-titulo"
                type="text"
                required
                className="form-input"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex.: Processo Seletivo Simplificado nº 003/2027 — Educação Básica"
              />
            </div>

            <div className="form-field col-4">
              <label htmlFor="ge-validade" className="form-label">
                Validade (meses) *
              </label>
              <input
                id="ge-validade"
                type="number"
                min={1}
                max={60}
                required
                className="form-input"
                value={validadeMeses}
                onChange={(e) => setValidadeMeses(Number(e.target.value))}
              />
            </div>

            <div className="form-field col-8">
              <label htmlFor="ge-email" className="form-label">
                E-mail Oficial de Atendimento / Recursos do Edital
              </label>
              <input
                id="ge-email"
                type="email"
                className="form-input"
                value={contatoEmail}
                onChange={(e) => setContatoEmail(e.target.value)}
                placeholder="Ex.: seletivo@municipio.pi.gov.br"
              />
            </div>

            <div id="ge-metodos-pagamento" tabIndex={-1} className="form-field col-12">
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
                <strong>
                  Exigir upload de PDF único da Prova de Títulos no ato da inscrição
                </strong>{" "}
                (cofre privado <code>s2-docs-private</code>)
              </label>
            </div>

            <div className="form-field col-12">
              <label htmlFor="ge-sha" className="form-label">
                Hash SHA-256 do PDF Oficial (calculado automaticamente no upload) *
              </label>
              <input
                id="ge-sha"
                type="text"
                required
                minLength={64}
                maxLength={64}
                className="form-input"
                value={pdfSha256}
                onChange={(e) => setPdfSha256(e.target.value.trim().toLowerCase())}
                placeholder="Envie o PDF no Passo 1 para preencher automaticamente os 64 caracteres hexadecimais"
              />
            </div>
          </div>

          {/* Múltiplos Cargos */}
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
                2.3. Quadro de Cargos, Vagas, Cotas e Taxas ({cargos.length} cargo(s))
              </h3>
              <div className="form-hint">
                Total imediato configurado: <strong>{totalImediatas} vagas</strong> ({totalAc} AC •{" "}
                {totalPcd} PcD • {totalPpp} PPP) + Cadastro Reserva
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
                  {cg.vagas_ac + cg.vagas_pcd + cg.vagas_ppp} vagas imediatas
                  {cg.possui_cadastro_reserva ? " + CR" : ""})
                </strong>
                {cargos.length > 1 ? (
                  <button
                    type="button"
                    className="btn-danger-outline"
                    onClick={() => solicitarRemocaoCargo(idx)}
                  >
                    ✕ Remover Cargo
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
                    className="form-input"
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

          {/* Cronograma Físico */}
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
                2.4. Cronograma Físico Oficial ({etapas.length} etapa(s) — America/Sao_Paulo)
              </h3>
              <div className="form-hint">
                A etapa com código <code>INSCRICAO</code> controla automaticamente a abertura e o
                bloqueio da ficha de inscrição pelo relógio do servidor.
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
              actionVerb="Remover"
              onFieldChange={atualizarEtapa}
              onRequestRemove={solicitarRemocaoEtapa}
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
                ? "✓ Rascunho Salvo! Abrindo Lista de Editais..."
                : ocupado || saveState.isBusy
                  ? `Salvando Rascunho (${saveState.percent}%)...`
                  : `Salvar Rascunho (${cargos.length} Cargo(s) e ${etapas.length} Etapa(s)) e Ir para Lista`}
            </button>
            <Link href="/gestao/editais" className="btn-outline-brand">
              Cancelar e Voltar à Lista
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
