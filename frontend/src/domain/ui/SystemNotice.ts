/**
 * Domínio Orientado a Objetos para Notificações Suspensas Persistentes (Regra 05 & Regra 06 §2).
 *
 * Categorias suportadas:
 * - `ERROR`: falhas de validação, regras de negócio, permissão ou comunicação (`#7f1d1d`);
 * - `SUCCESS`: confirmações de protocolo, gravação ou homologação (`#14532d`);
 * - `WARNING`: alertas preventivos (`#92400e`);
 * - `HELP`: orientações passo a passo de fluxo e ajuda contextual ao usuário (`#0b4f6c`).
 */

export type SystemNoticeSeverity = "ERROR" | "SUCCESS" | "WARNING" | "HELP";

export interface SystemNoticeAction {
  readonly label: string;
  readonly href?: string;
  readonly externalNewTab?: boolean;
  readonly primaryStyle?: boolean;
  readonly onClick?: () => void;
}

interface GuidanceRule {
  readonly matches: (normalizedMessage: string) => boolean;
  readonly guidance: string;
}

const DEFAULT_ERROR_GUIDANCE =
  "Confira as informações na tela e tente novamente. Todos os dados que você já preencheu foram mantidos.";

export class NoticeGuidanceResolver {
  private static readonly RULES: readonly GuidanceRule[] = [
    {
      matches: (m) =>
        (m.includes("cpf") || m.includes("e-mail") || m.includes("email")) &&
        (m.includes("já cadastrad") || m.includes("ja cadastrad") || m.includes("já existe")),
      guidance:
        "Você já possui conta cadastrada na plataforma. Acesse a aba 'Já tenho cadastro (Entrar)' usando seu CPF ou e-mail e sua senha.",
    },
    {
      matches: (m) => m.includes("cpf") && m.includes("inválid"),
      guidance:
        "Digite os 11 números do seu CPF conforme consta na Receita Federal. A pontuação (000.000.000-00) é preenchida automaticamente.",
    },
    {
      matches: (m) =>
        m.includes("confirmação de senha") ||
        (m.includes("senha") && m.includes("coincide")),
      guidance:
        "Digite exatamente a mesma senha nos campos 'Criar Senha' e 'Confirmar Senha' (mínimo de 8 caracteres).",
    },
    {
      matches: (m) =>
        m.includes("falha na autenticação") ||
        m.includes("credenciais") ||
        (m.includes("senha") && m.includes("verifique")),
      guidance:
        "Verifique se o usuário/CPF/e-mail está correto e se a tecla Caps Lock (maiúsculas) não está ativada.",
    },
    {
      matches: (m) =>
        m.includes("nome civil completo") || m.includes("nome e sobrenome"),
      guidance:
        "Preencha seu nome e sobrenome completos conforme documento oficial de identificação, sem números.",
    },
    {
      matches: (m) =>
        m.includes("sessão expir") ||
        m.includes("não autenticad") ||
        m.includes("token inválid"),
      guidance:
        "Sua sessão expirou por segurança. Faça login novamente para concluir a operação.",
    },
    {
      matches: (m) =>
        m.includes("segregação de funções") ||
        m.includes("sod") ||
        m.includes("próprio autor") ||
        m.includes("permissão"),
      guidance:
        "Por regra de governança e auditoria, este ato exige um operador com perfil distinto do autor original.",
    },
    {
      matches: (m) =>
        m.includes("já possui inscrição") || m.includes("já inscrito"),
      guidance:
        "Sua inscrição para este cargo já está registrada. Volte ao painel 'Minhas Inscrições' para consultar seu protocolo e pagamento.",
    },
    {
      matches: (m) =>
        m.includes("janela") || m.includes("prazo") || m.includes("encerrad"),
      guidance:
        "Consulte as datas e horários oficiais (horário de Brasília) no cronograma publicado na página do edital.",
    },
    {
      matches: (m) =>
        m.includes("formato") ||
        m.includes("tamanho") ||
        m.includes("assinatura binária") ||
        m.includes("10 mb") ||
        m.includes("5 mb"),
      guidance:
        "Selecione um arquivo válido dentro do limite de tamanho e nos formatos aceitos indicados abaixo do campo de anexo.",
    },
    {
      matches: (m) =>
        m.includes("conectar ao servidor") ||
        m.includes("conexão") ||
        m.includes("comunicação"),
      guidance:
        "Verifique sua conexão com a internet e aguarde alguns instantes antes de clicar novamente. Seus dados continuam preenchidos na tela.",
    },
  ];

  public static resolveForError(message: string, explicitGuidance?: string): string {
    const cleanExplicit = (explicitGuidance || "").trim();
    if (cleanExplicit) {
      return cleanExplicit;
    }
    const normalized = (message || "").toLocaleLowerCase("pt-BR");
    for (const rule of NoticeGuidanceResolver.RULES) {
      if (rule.matches(normalized)) {
        return rule.guidance;
      }
    }
    return DEFAULT_ERROR_GUIDANCE;
  }
}

export interface SystemNoticeOptions {
  readonly title?: string;
  readonly guidance?: string;
  readonly targetFieldLabel?: string;
  readonly secondaryAction?: SystemNoticeAction;
  readonly tertiaryAction?: SystemNoticeAction;
  readonly dismissLabel?: string;
}

export class SystemNotice {
  public readonly severity: SystemNoticeSeverity;
  public readonly title: string;
  public readonly message: string;
  public readonly guidance: string;
  public readonly targetFieldLabel: string;
  public readonly secondaryAction?: SystemNoticeAction;
  public readonly tertiaryAction?: SystemNoticeAction;
  public readonly dismissLabel: string;

  private constructor(params: {
    severity: SystemNoticeSeverity;
    title: string;
    message: string;
    guidance: string;
    targetFieldLabel?: string;
    secondaryAction?: SystemNoticeAction;
    tertiaryAction?: SystemNoticeAction;
    dismissLabel: string;
  }) {
    this.severity = params.severity;
    this.title = params.title;
    this.message = params.message;
    this.guidance = params.guidance;
    this.targetFieldLabel = params.targetFieldLabel ?? "";
    this.secondaryAction = params.secondaryAction;
    this.tertiaryAction = params.tertiaryAction;
    this.dismissLabel = params.dismissLabel;
  }

  public static error(message: string, options: SystemNoticeOptions = {}): SystemNotice {
    const trimmed = message.trim() || "Não foi possível concluir a operação solicitada.";
    return new SystemNotice({
      severity: "ERROR",
      title: options.title || "Atenção — Não foi possível concluir a ação",
      message: trimmed,
      guidance: NoticeGuidanceResolver.resolveForError(trimmed, options.guidance),
      targetFieldLabel: options.targetFieldLabel,
      secondaryAction: options.secondaryAction,
      tertiaryAction: options.tertiaryAction,
      dismissLabel: options.dismissLabel || "Entendi, fechar aviso",
    });
  }

  public static success(message: string, options: SystemNoticeOptions = {}): SystemNotice {
    const trimmed = message.trim();
    return new SystemNotice({
      severity: "SUCCESS",
      title: options.title || "Operação concluída com sucesso",
      message: trimmed,
      guidance: (options.guidance || "").trim(),
      targetFieldLabel: options.targetFieldLabel,
      secondaryAction: options.secondaryAction,
      tertiaryAction: options.tertiaryAction,
      dismissLabel: options.dismissLabel || "Entendi, fechar aviso",
    });
  }

  public static warning(message: string, options: SystemNoticeOptions = {}): SystemNotice {
    const trimmed = message.trim();
    return new SystemNotice({
      severity: "WARNING",
      title: options.title || "Aviso importante",
      message: trimmed,
      guidance: (options.guidance || "").trim(),
      targetFieldLabel: options.targetFieldLabel,
      secondaryAction: options.secondaryAction,
      tertiaryAction: options.tertiaryAction,
      dismissLabel: options.dismissLabel || "Entendi, fechar aviso",
    });
  }

  public static help(message: string, options: SystemNoticeOptions = {}): SystemNotice {
    const trimmed = message.trim();
    return new SystemNotice({
      severity: "HELP",
      title: options.title || "Ajuda e orientação para continuar",
      message: trimmed,
      guidance: (options.guidance || "").trim(),
      targetFieldLabel: options.targetFieldLabel,
      secondaryAction: options.secondaryAction,
      tertiaryAction: options.tertiaryAction,
      dismissLabel: options.dismissLabel || "Entendi, fechar ajuda",
    });
  }

  public static fromErrorOrSuccess(params: {
    error?: string;
    success?: string;
    errorOptions?: SystemNoticeOptions;
    successOptions?: SystemNoticeOptions;
  }): SystemNotice | null {
    if (params.error && params.error.trim()) {
      return SystemNotice.error(params.error, params.errorOptions);
    }
    if (params.success && params.success.trim()) {
      return SystemNotice.success(params.success, params.successOptions);
    }
    return null;
  }
}

type SystemNoticeListener = () => void;

/**
 * Barramento global observável (`useSyncExternalStore`) para disparo imperativo
 * de Notificações Suspensas a partir de qualquer serviço, hook ou módulo do sistema,
 * renderizadas pelo `<GlobalSuspendedNoticeHost />` no `RootLayout` (Regra 07).
 */
export class SystemNoticeBus {
  private static currentNotice: SystemNotice | null = null;
  private static readonly listeners = new Set<SystemNoticeListener>();

  public static publish(notice: SystemNotice): void {
    SystemNoticeBus.currentNotice = notice;
    SystemNoticeBus.emit();
  }

  public static clear(): void {
    if (!SystemNoticeBus.currentNotice) return;
    SystemNoticeBus.currentNotice = null;
    SystemNoticeBus.emit();
  }

  public static subscribe(listener: SystemNoticeListener): () => void {
    SystemNoticeBus.listeners.add(listener);
    return () => {
      SystemNoticeBus.listeners.delete(listener);
    };
  }

  public static getSnapshot(): SystemNotice | null {
    return SystemNoticeBus.currentNotice;
  }

  public static getServerSnapshot(): SystemNotice | null {
    return null;
  }

  private static emit(): void {
    for (const listener of SystemNoticeBus.listeners) {
      listener();
    }
  }
}

/**
 * Higienizador OOP de parâmetros transitórios na barra de endereços (Regra 07 §3).
 * Remove query params já consumidos ou inválidos usando `window.history.replaceState`
 * sem recarregar a página e sem deslocar `window.scrollY`.
 */
export class TransientUrlParamsCleaner {
  public static readonly TRANSIENT_NOTICE_PARAMS = [
    "protocolo",
    "novo_protocolo",
    "acesso_restrito",
    "criado",
    "editado",
  ] as const;

  public static removeParams(paramNames: readonly string[]): void {
    if (typeof window === "undefined" || paramNames.length === 0) return;
    const currentUrl = new URL(window.location.href);
    let mutated = false;
    for (const key of paramNames) {
      if (currentUrl.searchParams.has(key)) {
        currentUrl.searchParams.delete(key);
        mutated = true;
      }
    }
    if (mutated) {
      const cleanRelative = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
      window.history.replaceState(window.history.state, "", cleanRelative);
    }
  }

  public static setAndClean(options: {
    set?: Record<string, string>;
    remove?: readonly string[];
  }): void {
    if (typeof window === "undefined") return;
    const currentUrl = new URL(window.location.href);
    for (const key of options.remove ?? []) {
      currentUrl.searchParams.delete(key);
    }
    for (const [key, value] of Object.entries(options.set ?? {})) {
      if (value) {
        currentUrl.searchParams.set(key, value);
      } else {
        currentUrl.searchParams.delete(key);
      }
    }
    const cleanRelative = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
    window.history.replaceState(window.history.state, "", cleanRelative);
  }
}

/**
 * Árbitro Global de Exclusividade de Notificação Suspensa (Regra 07 §3.4).
 * Garante que apenas 1 única instância de `SuspendedNotice` esteja aberta na tela por vez:
 * ao abrir um novo aviso, qualquer aviso anterior aberto em outro componente é fechado.
 */
export class ActiveNoticeArbitrator {
  private static activeOwnerId: string | null = null;
  private static activeDismissCallback: (() => void) | null = null;

  public static claim(ownerId: string, dismissCallback: () => void): void {
    if (
      ActiveNoticeArbitrator.activeOwnerId &&
      ActiveNoticeArbitrator.activeOwnerId !== ownerId &&
      ActiveNoticeArbitrator.activeDismissCallback
    ) {
      const previousDismiss = ActiveNoticeArbitrator.activeDismissCallback;
      ActiveNoticeArbitrator.activeOwnerId = ownerId;
      ActiveNoticeArbitrator.activeDismissCallback = dismissCallback;
      previousDismiss();
      return;
    }

    ActiveNoticeArbitrator.activeOwnerId = ownerId;
    ActiveNoticeArbitrator.activeDismissCallback = dismissCallback;
  }

  public static release(ownerId: string): void {
    if (ActiveNoticeArbitrator.activeOwnerId === ownerId) {
      ActiveNoticeArbitrator.activeOwnerId = null;
      ActiveNoticeArbitrator.activeDismissCallback = null;
    }
  }
}
