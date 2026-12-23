/**
 * Domínio Orientado a Objetos para Validação, Apontamento de Campo com Erro e Status de Gravação (SOLID / Regra 05).
 *
 * Responsabilidades:
 * - `CertameFormPreValidator` (SRP): inspeciona preventivamente todos os campos (Órgão, Identificação,
 *   SHA-256, Cargos e as 20+ Etapas do Cronograma) e identifica o ID exato do campo HTML com problema.
 * - `CertameSaveErrorInterpreter` (SRP/OCP): traduz erros de validação local ou da API Python apontando
 *   exatamente qual seção/campo/etapa precisa de correção (`targetElementId` + `targetFieldLabel`).
 * - `CertameSaveProgressState` (Value Object imutável): estado visual exibido junto ao botão Salvar.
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
  readonly targetElementId?: string;
  readonly targetFieldLabel?: string;
}

export interface CargoValidationInput {
  readonly codigo: string;
  readonly nome: string;
  readonly escolaridade: string;
  readonly carga_horaria: string;
  readonly remuneracao_inicial: string;
  readonly taxa_inscricao: string;
}

export interface EtapaValidationInput {
  readonly codigo_etapa: string;
  readonly titulo: string;
  readonly inicio_local: string;
  readonly fim_local: string;
}

export interface CertamePreValidationContext {
  readonly isEditMode?: boolean;
  readonly requiresJustification?: boolean;
  readonly motivoEdicao?: string;
  readonly hasSelectedOrgao: boolean;
  readonly showingNewOrgaoForm: boolean;
  readonly novoOrgNome?: string;
  readonly novoOrgSigla?: string;
  readonly novoOrgCnpj?: string;
  readonly codigoCertame?: string;
  readonly codigoElementId?: string;
  readonly numeroEdital: string;
  readonly numeroElementId: string;
  readonly titulo: string;
  readonly tituloElementId: string;
  readonly metodosPagamentoCount: number;
  readonly pagamentoElementId: string;
  readonly pdfSha256: string;
  readonly shaElementId: string;
  readonly cargos: readonly CargoValidationInput[];
  readonly etapas: readonly EtapaValidationInput[];
}

export class CertameFormPreValidator {
  public static validate(ctx: CertamePreValidationContext): CertameSaveFailure | null {
    if (ctx.requiresJustification && (ctx.motivoEdicao || "").trim().length < 10) {
      return {
        httpStatus: null,
        title: "Falta informar a justificativa da edição",
        detail:
          "Como este edital já está publicado, informe o motivo/fundamentação com pelo menos 10 caracteres.",
        hint: "Clique no botão abaixo para ir direto ao campo 'Motivo / Fundamentação da Edição'.",
        targetElementId: "ed-motivo",
        targetFieldLabel: "Motivo / Fundamentação da Edição",
      };
    }

    if (!ctx.isEditMode && (ctx.showingNewOrgaoForm || !ctx.hasSelectedOrgao)) {
      if (!(ctx.novoOrgNome || "").trim()) {
        return {
          httpStatus: null,
          title: "Órgão Contratante não selecionado ou sem Nome Oficial",
          detail: "Informe o Nome Oficial do Órgão Contratante na seção 2.1 antes de salvar.",
          hint: "Se o órgão já existe na lista, clique em 'Usar Órgão Já Cadastrado'; caso seja novo, preencha Nome, Sigla e CNPJ.",
          targetElementId: "no-nome",
          targetFieldLabel: "2.1. Nome Oficial do Órgão Contratante",
        };
      }
      if (!(ctx.novoOrgSigla || "").trim()) {
        return {
          httpStatus: null,
          title: "Falta a Sigla do Órgão Contratante",
          detail: "Informe a sigla do órgão (ex.: PMBL-PI) na seção 2.1.",
          hint: "Clique abaixo para ir direto ao campo Sigla do Órgão.",
          targetElementId: "no-sigla",
          targetFieldLabel: "2.1. Sigla do Órgão Contratante",
        };
      }
      const cnpjDigits = (ctx.novoOrgCnpj || "").replace(/\D/g, "");
      if (cnpjDigits.length !== 14) {
        return {
          httpStatus: null,
          title: "CNPJ do Órgão Contratante incompleto ou inválido",
          detail: `O CNPJ informado possui ${cnpjDigits.length} dígito(s), mas são obrigatórios 14 dígitos numéricos.`,
          hint: "Confira o CNPJ do órgão na seção 2.1.",
          targetElementId: "no-cnpj",
          targetFieldLabel: "2.1. CNPJ do Órgão Contratante",
        };
      }
    }

    if (!ctx.isEditMode && !(ctx.codigoCertame || "").trim()) {
      return {
        httpStatus: null,
        title: "Código Único do Certame obrigatório",
        detail: "O campo 'Código Único do Certame' está em branco.",
        hint: "Preencha um identificador único (ex.: PMBL-002-2026).",
        targetElementId: ctx.codigoElementId || "ge-codigo",
        targetFieldLabel: "Código Único do Certame",
      };
    }

    if (!ctx.numeroEdital.trim()) {
      return {
        httpStatus: null,
        title: "Número do Edital obrigatório",
        detail: "O campo 'Nº do Edital' está em branco.",
        hint: "Informe o número oficial do edital (ex.: 002/2026).",
        targetElementId: ctx.numeroElementId,
        targetFieldLabel: "Nº do Edital",
      };
    }

    if (!ctx.titulo.trim()) {
      return {
        httpStatus: null,
        title: "Título Oficial do Edital obrigatório",
        detail: "O campo 'Título Oficial do Concurso / Seletivo' está em branco.",
        hint: "Informe o título oficial do certame.",
        targetElementId: ctx.tituloElementId,
        targetFieldLabel: "Título Oficial do Concurso / Seletivo",
      };
    }

    if (ctx.metodosPagamentoCount === 0) {
      return {
        httpStatus: null,
        title: "Nenhum meio de pagamento selecionado",
        detail: "É obrigatório marcar ao menos um meio de pagamento permitido pelo edital (Boleto, PIX ou GRU).",
        hint: "Marque a opção correspondente às regras financeiras do edital.",
        targetElementId: ctx.pagamentoElementId,
        targetFieldLabel: "Meios de Pagamento Permitidos",
      };
    }

    const shaClean = (ctx.pdfSha256 || "").trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(shaClean)) {
      return {
        httpStatus: null,
        title: "PDF Oficial ainda não importado (Hash SHA-256 ausente ou inválido)",
        detail:
          shaClean.length === 0
            ? "Nenhum PDF oficial foi importado no Passo 1, portanto o Hash SHA-256 está vazio."
            : `O Hash SHA-256 precisa ter exatamente 64 caracteres hexadecimais (atual: ${shaClean.length}).`,
        hint:
          shaClean.length === 0
            ? "Importe o arquivo PDF do órgão no Passo 1 para calcular o SHA-256 automaticamente."
            : "Corrija o campo Hash SHA-256 ou reimporte o PDF oficial.",
        targetElementId: shaClean.length === 0 ? "secao-upload-pdf" : ctx.shaElementId,
        targetFieldLabel:
          shaClean.length === 0
            ? "Passo 1 • Importar PDF Oficial do Órgão"
            : "Hash SHA-256 do PDF Oficial",
      };
    }

    const seenCodes = new Map<string, number>();
    for (let i = 0; i < ctx.cargos.length; i += 1) {
      const cg = ctx.cargos[i];
      const numCargo = i + 1;
      const codeTrim = (cg.codigo || "").trim().toUpperCase();
      if (!codeTrim) {
        return {
          httpStatus: null,
          title: `Cargo #${numCargo} está sem Código`,
          detail: `Preencha o campo 'Código' do Cargo #${numCargo}.`,
          hint: "Cada cargo precisa de um código identificador (ex.: PROF-01).",
          targetElementId: `cargo-cod-${i}`,
          targetFieldLabel: `Cargo #${numCargo} — Código`,
        };
      }
      if (seenCodes.has(codeTrim)) {
        const firstIdx = (seenCodes.get(codeTrim) ?? 0) + 1;
        return {
          httpStatus: null,
          title: `Código de cargo duplicado: ${codeTrim}`,
          detail: `O Cargo #${numCargo} usa o mesmo código "${codeTrim}" já utilizado no Cargo #${firstIdx}.`,
          hint: "Altere o código para que cada cargo possua um identificador exclusivo.",
          targetElementId: `cargo-cod-${i}`,
          targetFieldLabel: `Cargo #${numCargo} — Código (${codeTrim})`,
        };
      }
      seenCodes.set(codeTrim, i);

      if (!(cg.nome || "").trim()) {
        return {
          httpStatus: null,
          title: `Cargo #${numCargo} (${codeTrim}) está sem Denominação`,
          detail: `Preencha o nome/denominação do Cargo #${numCargo}.`,
          hint: "Informe o nome oficial do cargo conforme o quadro de vagas do edital.",
          targetElementId: `cargo-nome-${i}`,
          targetFieldLabel: `Cargo #${numCargo} — Denominação do Cargo`,
        };
      }

      if (Number.isNaN(Number(String(cg.remuneracao_inicial).replace(",", ".")))) {
        return {
          httpStatus: null,
          title: `Vencimento inválido no Cargo #${numCargo} (${codeTrim})`,
          detail: `O valor "${cg.remuneracao_inicial}" não é um número decimal válido (use formato 2433.89).`,
          hint: "Informe apenas números e ponto decimal para o vencimento.",
          targetElementId: `cargo-rem-${i}`,
          targetFieldLabel: `Cargo #${numCargo} — Vencimento (R$)`,
        };
      }

      if (Number.isNaN(Number(String(cg.taxa_inscricao).replace(",", ".")))) {
        return {
          httpStatus: null,
          title: `Taxa de inscrição inválida no Cargo #${numCargo} (${codeTrim})`,
          detail: `O valor "${cg.taxa_inscricao}" não é um número decimal válido (use formato 100.00).`,
          hint: "Informe apenas números e ponto decimal para a taxa.",
          targetElementId: `cargo-taxa-${i}`,
          targetFieldLabel: `Cargo #${numCargo} — Taxa (R$)`,
        };
      }
    }

    for (let i = 0; i < ctx.etapas.length; i += 1) {
      const et = ctx.etapas[i];
      const numEtapa = i + 1;
      if (!(et.codigo_etapa || "").trim()) {
        return {
          httpStatus: null,
          title: `Etapa #${numEtapa} do Cronograma está sem Código`,
          detail: `Informe o código identificador da Etapa #${numEtapa}.`,
          hint: "Use INSCRICAO para a etapa que abre/fecha as inscrições.",
          targetElementId: `etapa-cod-${i}`,
          targetFieldLabel: `Etapa #${numEtapa} — Código da Etapa`,
        };
      }
      if (!(et.titulo || "").trim()) {
        return {
          httpStatus: null,
          title: `Etapa #${numEtapa} (${et.codigo_etapa}) está sem Descrição`,
          detail: `Preencha a descrição da atividade na Etapa #${numEtapa}.`,
          hint: "Descreva a atividade oficial conforme o cronograma do edital.",
          targetElementId: `etapa-tit-${i}`,
          targetFieldLabel: `Etapa #${numEtapa} — Descrição da Atividade`,
        };
      }
      if (!et.inicio_local || !et.fim_local) {
        return {
          httpStatus: null,
          title: `Datas incompletas na Etapa #${numEtapa} (${et.titulo})`,
          detail: "Tanto a data/hora de início quanto a de encerramento são obrigatórias.",
          hint: "Preencha as duas datas da etapa destacada.",
          targetElementId: !et.inicio_local ? `etapa-ini-${i}` : `etapa-fim-${i}`,
          targetFieldLabel: `Etapa #${numEtapa} — Datas de Início/Encerramento`,
        };
      }
      if (new Date(et.inicio_local).getTime() >= new Date(et.fim_local).getTime()) {
        return {
          httpStatus: null,
          title: `Data inicial maior ou igual à data final na Etapa #${numEtapa}`,
          detail: `Na etapa "${et.titulo}", o início (${et.inicio_local.replace("T", " ")}) precisa ser anterior ao encerramento (${et.fim_local.replace("T", " ")}).`,
          hint: "Ajuste o ano/dia ou horário de encerramento desta etapa no cronograma (alguns PDFs trazem erro material de ano na digitação original do órgão).",
          targetElementId: `etapa-fim-${i}`,
          targetFieldLabel: `Etapa #${numEtapa} (${et.titulo}) — Data de Encerramento`,
        };
      }
    }

    return null;
  }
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

  public static persistingCertame(
    cargosCount: number,
    etapasCount: number
  ): CertameSaveProgressState {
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
  public static fromHttpResponse(
    status: number,
    rawText: string,
    etapas: readonly EtapaValidationInput[] = [],
    isEditMode = false
  ): CertameSaveFailure {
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
        hint: "Clique em 'Renovar Sessão em Nova Aba', faça login e volte aqui para clicar em Salvar.",
      };
    }

    if (status === 409) {
      const isCodigoConflict = /código\/slug|código/i.test(parsedDetail);
      return {
        httpStatus: 409,
        title: isCodigoConflict
          ? "Este Código Único de Certame já está cadastrado no sistema"
          : "Conflito de cadastro ou concorrência (HTTP 409)",
        detail:
          parsedDetail ||
          "Já existe um certame salvo com este Código Único / Slug no banco de dados.",
        hint: isCodigoConflict
          ? "Se você já salvou este edital, abra a Lista de Editais Cadastrados; se quiser cadastrar outro, altere o 'Código Único do Certame'."
          : "Recarregue os dados ou confira a lista de editais.",
        targetElementId: !isEditMode && isCodigoConflict ? "ge-codigo" : undefined,
        targetFieldLabel: !isEditMode && isCodigoConflict ? "Código Único do Certame" : undefined,
      };
    }

    // Mapeia erro de etapa específica retornado pelo backend ("Na etapa '...', a data/hora inicial...")
    const etapaMatch = parsedDetail.match(/Na etapa '([^']+)'/i);
    if (etapaMatch) {
      const targetTitle = etapaMatch[1].trim().toLowerCase();
      const idx = etapas.findIndex((e) => (e.titulo || "").trim().toLowerCase() === targetTitle);
      if (idx >= 0) {
        return {
          httpStatus: status,
          title: `Data inválida na Etapa #${idx + 1} do Cronograma`,
          detail: parsedDetail,
          hint: "Clique no botão abaixo para rolar diretamente até a etapa com data invertida e corrigi-la.",
          targetElementId: `etapa-fim-${idx}`,
          targetFieldLabel: `Etapa #${idx + 1} — ${etapas[idx].titulo}`,
        };
      }
    }

    if (/CNPJ/i.test(parsedDetail)) {
      return {
        httpStatus: status,
        title: "Erro no CNPJ do Órgão Contratante",
        detail: parsedDetail,
        hint: "Corrija o CNPJ na seção 2.1 (14 dígitos numéricos).",
        targetElementId: "no-cnpj",
        targetFieldLabel: "2.1. CNPJ do Órgão Contratante",
      };
    }

    if (status === 422 || status === 400) {
      return {
        httpStatus: status,
        title: `Campo recusado na validação normativa (HTTP ${status})`,
        detail:
          parsedDetail ||
          "Verifique os campos obrigatórios, valores monetários e datas do cronograma.",
        hint: "Corrija o item apontado acima e clique em Salvar novamente.",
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
