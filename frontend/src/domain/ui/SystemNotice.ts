/**
 * Domínio Orientado a Objetos para Notificações Suspensas Persistentes (Regra 05 & Regra 06 §2).
 *
 * Princípios SOLID aplicados:
 * - SRP: `SystemNotice` modela apenas o estado imutável da notificação; `NoticeGuidanceResolver`
 *   concentra apenas a tradução de mensagens técnicas/negociais em orientações práticas ao usuário.
 * - OCP: Novas regras de orientação podem ser adicionadas em ` GUIDANCE_RULES` sem alterar os componentes React.
 * - ISP: `SystemNoticeAction` expõe contrato mínimo para ações contextuais (link ou callback).
 */

export type SystemNoticeSeverity = "ERROR" | "SUCCESS" | "WARNING";

export interface SystemNoticeAction {
  readonly label: string;
  readonly href?: string;
  readonly externalNewTab?: boolean;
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
  readonly dismissLabel?: string;
}

export class SystemNotice {
  public readonly severity: SystemNoticeSeverity;
  public readonly title: string;
  public readonly message: string;
  public readonly guidance: string;
  public readonly targetFieldLabel: string;
  public readonly secondaryAction?: SystemNoticeAction;
  public readonly dismissLabel: string;

  private constructor(params: {
    severity: SystemNoticeSeverity;
    title: string;
    message: string;
    guidance: string;
    targetFieldLabel?: string;
    secondaryAction?: SystemNoticeAction;
    dismissLabel: string;
  }) {
    this.severity = params.severity;
    this.title = params.title;
    this.message = params.message;
    this.guidance = params.guidance;
    this.targetFieldLabel = params.targetFieldLabel ?? "";
    this.secondaryAction = params.secondaryAction;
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
      dismissLabel: options.dismissLabel || "Entendi, fechar aviso",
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
