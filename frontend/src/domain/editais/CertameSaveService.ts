/**
 * Domínio Orientado a Objetos para Status, Progresso e Diagnóstico de Gravação de Edital (SOLID / Regra 05).
 *
 * Responsabilidades:
 * - `CertameSaveProgressState` (Value Object imutável): encapsula as etapas da gravação do rascunho/edição.
 * - `CertameSaveErrorInterpreter` (SRP): normaliza qualquer falha HTTP/JSON/HTML/Rede em mensagem acionável
 *   exibida imediatamente junto ao botão de salvar.
 */

export type CertameSavePhase =
  | "IDLE"
  | "VALIDATING"
  | "PERSISTING_ORG"
  | "PERSISTING_CERTAME"
  | "REDIRECTING"
  | "FAILED";

export interface CertameSaveFailure {
  readonly httpStatus: number | null;
  readonly title: string;
  readonly detail: string;
  readonly hint: string;
}

export class CertameSaveProgressState {
  public readonly phase: CertameSavePhase;
  public readonly percent: number;
  public readonly headline: string;
  public readonly detailMessage: string;
  public readonly failure: CertameSaveFailure | null;

  private constructor(params: {
    phase: CertameSavePhase;
    percent: number;
    headline?: string;
    detailMessage?: string;
    failure?: CertameSaveFailure | null;
  }) {
    this.phase = params.phase;
    this.percent = Math.max(0, Math.min(100, Math.round(params.percent)));
    this.headline = params.headline ?? "";
    this.detailMessage = params.detailMessage ?? "";
    this.failure = params.failure ?? null;
  }

  public static idle(): CertameSaveProgressState {
    return new CertameSaveProgressState({ phase: "IDLE", percent: 0 });
  }

  public static validating(): CertameSaveProgressState {
    return new CertameSaveProgressState({
      phase: "VALIDATING",
      percent: 15,
      headline: "Etapa 1 de 3 — Validando campos obrigatórios, cotas e datas do cronograma...",
      detailMessage: "Verificando consistência do formulário antes de enviar ao banco PostgreSQL.",
    });
  }

  public static persistingOrg(sigla: string): CertameSaveProgressState {
    return new CertameSaveProgressState({
      phase: "PERSISTING_ORG",
      percent: 38,
      headline: `Etapa 2 de 3 — Vinculando automaticamente o Órgão Contratante (${sigla})...`,
      detailMessage: "Validando CNPJ e registrando o órgão na trilha de auditoria.",
    });
  }

  public static persistingCertame(cargosCount: number, etapasCount: number): CertameSaveProgressState {
    return new CertameSaveProgressState({
      phase: "PERSISTING_CERTAME",
      percent: 72,
      headline: `Etapa 2 de 3 — Gravando edital, ${cargosCount} cargo(s), ${etapasCount} etapa(s) e assinatura HMAC-SHA256...`,
      detailMessage:
        "Persistindo transação atômica no PostgreSQL e vinculando o PDF oficial no repositório normativo.",
    });
  }

  public static redirecting(codigoCertame: string): CertameSaveProgressState {
    return new CertameSaveProgressState({
      phase: "REDIRECTING",
      percent: 100,
      headline: `✓ Edital ${codigoCertame} salvo com sucesso!`,
      detailMessage:
        "Redirecionando agora para a fila de Editais Cadastrados & Homologação (4 Olhos)...",
    });
  }

  public static failed(failure: CertameSaveFailure): CertameSaveProgressState {
    return new CertameSaveProgressState({
      phase: "FAILED",
      percent: 100,
      headline: failure.title,
      detailMessage: failure.detail,
      failure,
    });
  }

  public get isBusy(): boolean {
    return (
      this.phase === "VALIDATING" ||
      this.phase === "PERSISTING_ORG" ||
      this.phase === "PERSISTING_CERTAME" ||
      this.phase === "REDIRECTING"
    );
  }
}

export class CertameSaveErrorInterpreter {
  public static fromValidation(detail: string, hint: string): CertameSaveFailure {
    return {
      httpStatus: null,
      title: "Pendência de preenchimento antes de salvar",
      detail,
      hint,
    };
  }

  public static fromHttpResponse(status: number, rawText: string): CertameSaveFailure {
    let parsedDetail = "";
    const trimmed = (rawText || "").trim();
    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed) as { detail?: unknown; message?: unknown };
        if (typeof parsed.detail === "string") {
          parsedDetail = parsed.detail;
        } else if (Array.isArray(parsed.detail)) {
          parsedDetail = parsed.detail
            .map((item) =>
              typeof item === "object" && item && "msg" in item
                ? `${"loc" in item ? String((item as { loc: unknown }).loc) + ": " : ""}${String((item as { msg: unknown }).msg)}`
                : String(item)
            )
            .join(" | ");
        } else if (typeof parsed.message === "string") {
          parsedDetail = parsed.message;
        }
      } catch {
        if (!/^\s*<!doctype\s+html|^\s*<html/i.test(trimmed)) {
          parsedDetail = trimmed.slice(0, 280);
        }
      }
    }

    if (status === 401) {
      return {
        httpStatus: 401,
        title: "Sessão expirada ao tentar salvar o edital (HTTP 401)",
        detail: parsedDetail || "Sua sessão administrativa expirou antes da gravação.",
        hint: "Abra /gestao/login em outra aba para renovar a sessão e clique em Salvar novamente.",
      };
    }

    if (status === 409) {
      return {
        httpStatus: 409,
        title: "Conflito de código já existente ou concorrência (HTTP 409)",
        detail:
          parsedDetail ||
          "Já existe um certame cadastrado com este Código Único / Slug no banco de dados.",
        hint: "Altere o campo 'Código Único do Certame' na seção 2.2 ou acesse 'Editais Cadastrados' para ver se ele já foi salvo.",
      };
    }

    if (status === 422 || status === 400) {
      return {
        httpStatus: status,
        title: `Validação recusada pelas regras normativas (HTTP ${status})`,
        detail:
          parsedDetail ||
          "Verifique se todas as etapas possuem data inicial anterior à final e se todos os cargos possuem código e valores numéricos válidos.",
        hint: "Corrija o campo indicado acima e clique em Salvar novamente.",
      };
    }

    return {
      httpStatus: status,
      title: `Falha no servidor ao gravar o edital (HTTP ${status})`,
      detail:
        parsedDetail ||
        "O motor Python ou o banco de dados demorou a responder durante a gravação transacional.",
      hint: "Aguarde alguns segundos e tente clicar em Salvar novamente.",
    };
  }

  public static fromNetworkOrTimeout(isTimeout: boolean): CertameSaveFailure {
    return isTimeout
      ? {
          httpStatus: null,
          title: "Tempo limite excedido ao salvar o rascunho",
          detail: "O servidor demorou mais de 45 segundos para confirmar a gravação.",
          hint: "Verifique em 'Editais Cadastrados' se o rascunho já entrou na lista antes de reenviar.",
        }
      : {
          httpStatus: null,
          title: "Falha de conexão de rede ao salvar o edital",
          detail: "Não foi possível completar a requisição até o servidor.",
          hint: "Verifique sua conexão com a internet e clique em Salvar novamente.",
        };
  }
}
