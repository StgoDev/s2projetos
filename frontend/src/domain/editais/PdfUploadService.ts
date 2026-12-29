/**
 * Domínio e Serviço Orientado a Objetos para Upload e Análise de PDF de Editais (SOLID / Regra 05).
 *
 * Responsabilidades segregadas:
 * 1. `PdfFilePreValidator` (SRP): valida extensão, tamanho (> 0 e <= 25 MB) e assinatura local `%PDF-` antes da rede.
 * 2. `PdfUploadErrorInterpreter` (SRP/OCP): traduz códigos HTTP, respostas HTML de Proxy/Nginx (413/502/504)
 *    e falhas de conexão/timeout em diagnósticos claros e acionáveis para o operador.
 * 3. `PdfUploadProgressState` (Value Object imutável): representa cada etapa visual do upload e extração.
 * 4. `PdfUploadClient` (DIP): encapsula `XMLHttpRequest` com `upload.onprogress` real, timeout e cancelamento.
 */

import { AsyncActivityBus } from "@/domain/ui/AsyncFeedbackTracker";

export const MAX_EDITAL_PDF_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const DEFAULT_PDF_UPLOAD_TIMEOUT_MS = 90_000; // 90 segundos

export type PdfUploadPhase =
  | "IDLE"
  | "VALIDATING_LOCAL"
  | "UPLOADING"
  | "ANALYZING_SERVER"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export interface PdfUploadFailureInfo {
  readonly httpStatus: number | null;
  readonly errorCode: string;
  readonly title: string;
  readonly detail: string;
  readonly remediationHint: string;
}

export class PdfUploadProgressState {
  public readonly phase: PdfUploadPhase;
  public readonly percent: number;
  public readonly fileName: string;
  public readonly totalBytes: number;
  public readonly uploadedBytes: number;
  public readonly statusMessage: string;
  public readonly summaryMessage: string;
  public readonly failure: PdfUploadFailureInfo | null;

  private constructor(params: {
    phase: PdfUploadPhase;
    percent: number;
    fileName?: string;
    totalBytes?: number;
    uploadedBytes?: number;
    statusMessage?: string;
    summaryMessage?: string;
    failure?: PdfUploadFailureInfo | null;
  }) {
    this.phase = params.phase;
    this.percent = Math.max(0, Math.min(100, Math.round(params.percent)));
    this.fileName = params.fileName ?? "";
    this.totalBytes = params.totalBytes ?? 0;
    this.uploadedBytes = params.uploadedBytes ?? 0;
    this.statusMessage = params.statusMessage ?? "";
    this.summaryMessage = params.summaryMessage ?? "";
    this.failure = params.failure ?? null;
  }

  public static idle(): PdfUploadProgressState {
    return new PdfUploadProgressState({
      phase: "IDLE",
      percent: 0,
    });
  }

  public static validatingLocal(fileName: string, totalBytes: number): PdfUploadProgressState {
    return new PdfUploadProgressState({
      phase: "VALIDATING_LOCAL",
      percent: 6,
      fileName,
      totalBytes,
      uploadedBytes: 0,
      statusMessage: "Etapa 1 de 3 — Validando arquivo PDF selecionado no navegador...",
    });
  }

  public static uploading(
    fileName: string,
    uploadedBytes: number,
    totalBytes: number
  ): PdfUploadProgressState {
    const ratio = totalBytes > 0 ? Math.min(1, uploadedBytes / totalBytes) : 0;
    // Reserva 10%..72% para a transferência de rede e 72%..96% para a leitura das páginas no servidor
    const mappedPercent = Math.round(10 + ratio * 62);
    return new PdfUploadProgressState({
      phase: "UPLOADING",
      percent: mappedPercent,
      fileName,
      totalBytes,
      uploadedBytes,
      statusMessage: `Etapa 2 de 3 — Enviando PDF com segurança ao servidor (${Math.round(ratio * 100)}% transferido)...`,
    });
  }

  public static analyzingServer(fileName: string, totalBytes: number): PdfUploadProgressState {
    return new PdfUploadProgressState({
      phase: "ANALYZING_SERVER",
      percent: 88,
      fileName,
      totalBytes,
      uploadedBytes: totalBytes,
      statusMessage:
        "Etapa 3 de 3 — Calculando hash SHA-256, gravando no repositório normativo e extraindo órgão, cargos e cronograma...",
    });
  }

  public static completed(
    fileName: string,
    totalBytes: number,
    summaryMessage: string
  ): PdfUploadProgressState {
    return new PdfUploadProgressState({
      phase: "COMPLETED",
      percent: 100,
      fileName,
      totalBytes,
      uploadedBytes: totalBytes,
      statusMessage: "Concluído — PDF oficial validado e dados normativos extraídos!",
      summaryMessage,
    });
  }

  public static failed(
    fileName: string,
    totalBytes: number,
    failure: PdfUploadFailureInfo
  ): PdfUploadProgressState {
    return new PdfUploadProgressState({
      phase: "FAILED",
      percent: 100,
      fileName,
      totalBytes,
      uploadedBytes: 0,
      statusMessage: failure.title,
      failure,
    });
  }

  public static cancelled(fileName: string, totalBytes: number): PdfUploadProgressState {
    return new PdfUploadProgressState({
      phase: "CANCELLED",
      percent: 0,
      fileName,
      totalBytes,
      uploadedBytes: 0,
      statusMessage: "Envio do PDF cancelado pelo operador. Você pode selecionar outro arquivo.",
    });
  }

  public get isBusy(): boolean {
    return (
      this.phase === "VALIDATING_LOCAL" ||
      this.phase === "UPLOADING" ||
      this.phase === "ANALYZING_SERVER"
    );
  }

  public get currentStepNumber(): 0 | 1 | 2 | 3 {
    if (this.phase === "IDLE" || this.phase === "CANCELLED") return 0;
    if (this.phase === "VALIDATING_LOCAL") return 1;
    if (this.phase === "UPLOADING") return 2;
    return 3;
  }

  public static formatSizeLabel(bytes: number): string {
    if (!bytes || bytes <= 0) return "0 KB";
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
}

export class PdfFilePreValidator {
  public static async validate(file: File): Promise<PdfUploadFailureInfo | null> {
    if (file.size === 0) {
      return {
        httpStatus: null,
        errorCode: "EMPTY_FILE",
        title: "O arquivo selecionado está vazio (0 KB)",
        detail: `O arquivo "${file.name}" não possui conteúdo válido para leitura.`,
        remediationHint: "Verifique o arquivo no seu computador e selecione um PDF íntegro.",
      };
    }

    if (file.size > MAX_EDITAL_PDF_SIZE_BYTES) {
      const mbAtual = PdfUploadProgressState.formatSizeLabel(file.size);
      return {
        httpStatus: null,
        errorCode: "FILE_TOO_LARGE_CLIENT",
        title: "Arquivo PDF acima do limite permitido (25 MB)",
        detail: `O arquivo "${file.name}" possui ${mbAtual}, excedendo o teto operacional de 25,00 MB.`,
        remediationHint:
          "Exporte o PDF otimizado para publicação web ou comprima imagens escaneadas antes de enviar.",
      };
    }

    const lowerName = (file.name || "").toLowerCase();
    const mimeOk = !file.type || file.type === "application/pdf";
    const extOk = lowerName.endsWith(".pdf");
    if (!mimeOk && !extOk) {
      return {
        httpStatus: null,
        errorCode: "INVALID_EXTENSION",
        title: "Formato de arquivo incompatível",
        detail: `O sistema aceita exclusivamente documentos em formato PDF (.pdf). Arquivo recebido: "${file.name}".`,
        remediationHint: "Converta ou salve o edital oficial como PDF antes da importação.",
      };
    }

    // Inspeção rápida dos primeiros 5 bytes (%PDF-) quando suportado pelo navegador
    if (typeof file.slice === "function") {
      try {
        const headerSlice = file.slice(0, 5);
        const buf =
          typeof headerSlice.arrayBuffer === "function" ? await headerSlice.arrayBuffer() : null;
        if (buf && buf.byteLength >= 5) {
          const sig = new TextDecoder("ascii").decode(new Uint8Array(buf));
          if (sig !== "%PDF-") {
            return {
              httpStatus: null,
              errorCode: "INVALID_PDF_MAGIC_BYTES",
              title: "O arquivo selecionado não é um PDF autêntico",
              detail: `A assinatura binária inicial do arquivo "${file.name}" não corresponde ao padrão PDF (%PDF-).`,
              remediationHint:
                "Abra o documento original e utilize 'Salvar como PDF' ou 'Imprimir em PDF' para gerar um PDF válido.",
            };
          }
        }
      } catch {
        // Segue para validação definitiva de magic bytes no backend Python
      }
    }

    return null;
  }
}

export class PdfUploadErrorInterpreter {
  public static fromHttpResponse(status: number, rawBody: string): PdfUploadFailureInfo {
    const extracted = PdfUploadErrorInterpreter.extractJsonMessage(rawBody);

    if (status === 401) {
      return {
        httpStatus: 401,
        errorCode: "SESSION_EXPIRED",
        title: "Sessão administrativa expirada ou bloqueada pelo navegador (HTTP 401)",
        detail:
          extracted.detail ||
          "Sua sessão de Gestão Interna não foi enviada ou expirou antes da conclusão do upload.",
        remediationHint:
          "Autentique-se novamente em /gestao/login. Se estiver acessando via HTTP puro (sem HTTPS/domínio), verifique se COOKIE_SECURE=false no ambiente.",
      };
    }

    if (status === 403) {
      return {
        httpStatus: 403,
        errorCode: "FORBIDDEN_ROLE",
        title: "Permissão insuficiente para importar PDF de edital (HTTP 403)",
        detail:
          extracted.detail ||
          "Apenas operadores com o perfil GESTOR_EDITAL podem enviar ou substituir PDFs normativos.",
        remediationHint:
          "Acesse com a conta de Gestor de Edital (ex.: gestor.edital) para realizar o cadastro.",
      };
    }

    if (status === 413) {
      return {
        httpStatus: 413,
        errorCode: "PAYLOAD_TOO_LARGE",
        title: "Upload bloqueado pelo limite de tamanho do Servidor / Proxy Reverso (HTTP 413)",
        detail:
          extracted.detail ||
          "O proxy reverso (ex.: Nginx / Traefik) rejeitou o tamanho do PDF antes de entregá-lo à aplicação.",
        remediationHint:
          "Se estiver usando Nginx na VPS, adicione `client_max_body_size 30M;` na configuração do domínio ou utilize um PDF menor.",
      };
    }

    if (status === 422 || status === 400) {
      return {
        httpStatus: status,
        errorCode: extracted.code || "INVALID_PDF_CONTENT",
        title: `Não foi possível validar ou extrair o PDF enviado (HTTP ${status})`,
        detail:
          extracted.detail ||
          "O documento enviado está protegido por senha, corrompido ou fora do padrão PDF.",
        remediationHint:
          "Verifique se o PDF abre normalmente no leitor e não possui bloqueio de criptografia/senha.",
      };
    }

    if (status === 502 || status === 503 || status === 504) {
      return {
        httpStatus: status,
        errorCode: extracted.code || "UPSTREAM_UNAVAILABLE",
        title: `Serviço de extração ou repositório de arquivos indisponível (HTTP ${status})`,
        detail:
          extracted.detail ||
          "O motor Python de leitura de PDF ou o storage MinIO demorou a responder ou está reiniciando.",
        remediationHint:
          "Aguarde alguns segundos e clique em 'Selecionar PDF' novamente, ou verifique `docker compose ps` na VPS.",
      };
    }

    return {
      httpStatus: status,
      errorCode: extracted.code || `HTTP_${status}`,
      title: `Erro inesperado ao processar o PDF no servidor (HTTP ${status})`,
      detail:
        extracted.detail ||
        "O servidor encontrou uma falha interna ao processar as páginas do documento.",
      remediationHint:
        "Tente enviar o arquivo novamente. Caso persista, consulte os logs do container `backend`.",
    };
  }

  public static fromNetworkFailure(kind: "NETWORK" | "TIMEOUT"): PdfUploadFailureInfo {
    if (kind === "TIMEOUT") {
      return {
        httpStatus: null,
        errorCode: "UPLOAD_TIMEOUT",
        title: "Tempo limite excedido durante o envio/leitura do PDF",
        detail:
          "A conexão levou mais de 90 segundos para concluir a transferência e a leitura das páginas.",
        remediationHint:
          "Verifique a estabilidade da sua internet com o servidor e tente reenviar o PDF.",
      };
    }

    return {
      httpStatus: null,
      errorCode: "NETWORK_ERROR",
      title: "Falha de conexão de rede ao enviar o PDF",
      detail:
        "A conexão com o servidor foi interrompida antes de receber a resposta da análise do PDF.",
      remediationHint:
        "Verifique sua conexão ou se o proxy reverso / container frontend está ativo e tente novamente.",
    };
  }

  private static extractJsonMessage(rawBody: string): { detail: string; code: string } {
    const trimmed = (rawBody || "").trim();
    if (!trimmed) {
      return { detail: "", code: "" };
    }

    try {
      const parsed = JSON.parse(trimmed) as {
        detail?: unknown;
        message?: unknown;
        code?: unknown;
      };
      const rawDetail =
        typeof parsed.detail === "string"
          ? parsed.detail
          : typeof parsed.message === "string"
            ? parsed.message
            : Array.isArray(parsed.detail)
              ? parsed.detail
                  .map((item) =>
                    typeof item === "object" && item && "msg" in item
                      ? String((item as { msg: unknown }).msg)
                      : String(item)
                  )
                  .join("; ")
              : "";
      const cleanDetail = PdfUploadErrorInterpreter.looksLikeHtml(rawDetail) ? "" : rawDetail;
      return {
        detail: cleanDetail,
        code: typeof parsed.code === "string" ? parsed.code : "",
      };
    } catch {
      // Nunca despeja HTML bruto de proxy (Nginx <html>...) para o operador
      if (PdfUploadErrorInterpreter.looksLikeHtml(trimmed)) {
        return { detail: "", code: "UPSTREAM_HTML_ERROR" };
      }
      return { detail: trimmed.slice(0, 280), code: "" };
    }
  }

  private static looksLikeHtml(text: string): boolean {
    return /^\s*<!doctype\s+html|^\s*<html/i.test(text);
  }
}

export interface PdfUploadExecutionHandle<TResponse> {
  readonly promise: Promise<TResponse>;
  abort: () => void;
}

export class PdfUploadClient {
  private readonly endpointUrl: string;
  private readonly timeoutMs: number;

  public constructor(
    endpointUrl = "/api/gestao/editais/upload-pdf",
    timeoutMs = DEFAULT_PDF_UPLOAD_TIMEOUT_MS
  ) {
    this.endpointUrl = endpointUrl;
    this.timeoutMs = timeoutMs;
  }

  public uploadAndAnalyze<TResponse>(
    file: File,
    onProgress: (state: PdfUploadProgressState) => void
  ): PdfUploadExecutionHandle<TResponse> {
    let activeXhr: XMLHttpRequest | null = null;
    let abortedByUser = false;
    let busToken: string | null = AsyncActivityBus.begin(
      `Enviando e analisando PDF "${file.name}"...`
    );

    const releaseBus = () => {
      if (busToken) {
        AsyncActivityBus.end(busToken);
        busToken = null;
      }
    };

    const promise = (async (): Promise<TResponse> => {
      try {
        onProgress(PdfUploadProgressState.validatingLocal(file.name, file.size));

        const validationError = await PdfFilePreValidator.validate(file);
        if (validationError) {
          onProgress(PdfUploadProgressState.failed(file.name, file.size, validationError));
          throw validationError;
        }

        const formData = new FormData();
        formData.append("arquivo", file);

        return await new Promise<TResponse>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          activeXhr = xhr;

          xhr.open("POST", this.endpointUrl, true);
          xhr.timeout = this.timeoutMs;
          xhr.withCredentials = true;

          onProgress(PdfUploadProgressState.uploading(file.name, 0, file.size));

          xhr.upload.onprogress = (evt: ProgressEvent<EventTarget>) => {
            if (abortedByUser) return;
            const total = evt.lengthComputable && evt.total > 0 ? evt.total : file.size;
            const loaded = Math.min(total, evt.loaded);
            if (loaded >= total) {
              onProgress(PdfUploadProgressState.analyzingServer(file.name, file.size));
            } else {
              onProgress(PdfUploadProgressState.uploading(file.name, loaded, total));
            }
          };

          xhr.upload.onload = () => {
            if (!abortedByUser) {
              onProgress(PdfUploadProgressState.analyzingServer(file.name, file.size));
            }
          };

          xhr.onload = () => {
            const rawText = xhr.responseText || "";
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                const parsed = JSON.parse(rawText) as TResponse;
                resolve(parsed);
              } catch {
                const parseFailure = PdfUploadErrorInterpreter.fromHttpResponse(502, rawText);
                onProgress(PdfUploadProgressState.failed(file.name, file.size, parseFailure));
                reject(parseFailure);
              }
              return;
            }

            const httpFailure = PdfUploadErrorInterpreter.fromHttpResponse(xhr.status, rawText);
            onProgress(PdfUploadProgressState.failed(file.name, file.size, httpFailure));
            reject(httpFailure);
          };

          xhr.onerror = () => {
            if (abortedByUser) return;
            const netFailure = PdfUploadErrorInterpreter.fromNetworkFailure("NETWORK");
            onProgress(PdfUploadProgressState.failed(file.name, file.size, netFailure));
            reject(netFailure);
          };

          xhr.ontimeout = () => {
            if (abortedByUser) return;
            const timeoutFailure = PdfUploadErrorInterpreter.fromNetworkFailure("TIMEOUT");
            onProgress(PdfUploadProgressState.failed(file.name, file.size, timeoutFailure));
            reject(timeoutFailure);
          };

          xhr.onabort = () => {
            abortedByUser = true;
            onProgress(PdfUploadProgressState.cancelled(file.name, file.size));
            reject({
              httpStatus: null,
              errorCode: "USER_CANCELLED",
              title: "Upload cancelado pelo operador",
              detail: "O envio do arquivo PDF foi interrompido.",
              remediationHint: "Selecione novamente o PDF quando desejar retomar.",
            } satisfies PdfUploadFailureInfo);
          };

          xhr.send(formData);
        });
      } finally {
        releaseBus();
      }
    })();

    return {
      promise,
      abort: () => {
        abortedByUser = true;
        releaseBus();
        if (activeXhr) {
          activeXhr.abort();
        }
      },
    };
  }
}
