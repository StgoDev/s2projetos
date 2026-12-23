/**
 * Objeto de Valor imutável (OOP / SOLID - SRP & OCP) que encapsula
 * os metadados exatos do item a ser removido ou arquivado mediante confirmação explícita.
 */
export interface CargoPreviewSnapshot {
  codigo: string;
  nome: string;
  carga_horaria: string;
  remuneracao_inicial: string;
  taxa_inscricao: string;
  vagas_ac: number;
  vagas_pcd: number;
  vagas_ppp: number;
}

export interface EtapaPreviewSnapshot {
  codigo_etapa: string;
  titulo: string;
  inicio_local: string;
  fim_local: string;
}

export type DestructiveVerb = "Remover" | "Arquivar";

export class DeletionConfirmationRequest {
  public readonly verb: DestructiveVerb;
  public readonly categoryLabel: string;
  public readonly identifier: string;
  public readonly title: string;
  public readonly details: string;
  private readonly executeCallback: () => void;

  public constructor(params: {
    verb: DestructiveVerb;
    categoryLabel: string;
    identifier: string;
    title: string;
    details: string;
    onConfirm: () => void;
  }) {
    this.verb = params.verb;
    this.categoryLabel = params.categoryLabel;
    this.identifier = params.identifier || "(Sem código)";
    this.title = params.title || "(Sem descrição preenchida)";
    this.details = params.details;
    this.executeCallback = params.onConfirm;
  }

  public confirm(): void {
    this.executeCallback();
  }

  public get dialogHeading(): string {
    return `Confirmar ação: deseja realmente ${this.verb.toLowerCase()} este registro?`;
  }

  public get confirmButtonLabel(): string {
    return `Sim, ${this.verb} ${this.categoryLabel}`;
  }

  public static forCargo(
    cargo: CargoPreviewSnapshot,
    index: number,
    verb: DestructiveVerb,
    onConfirm: () => void
  ): DeletionConfirmationRequest {
    const totalVagas =
      Number(cargo.vagas_ac || 0) + Number(cargo.vagas_pcd || 0) + Number(cargo.vagas_ppp || 0);
    return new DeletionConfirmationRequest({
      verb,
      categoryLabel: "Cargo do Edital",
      identifier: cargo.codigo || `CARGO #${index + 1}`,
      title: cargo.nome || `Cargo #${index + 1}`,
      details:
        `Jornada: ${cargo.carga_horaria || "-"} • Vagas imediatas: ${totalVagas} ` +
        `(${cargo.vagas_ac} AC / ${cargo.vagas_pcd} PcD / ${cargo.vagas_ppp} PPP) • ` +
        `Vencimento: R$ ${cargo.remuneracao_inicial || "0.00"} • Taxa: R$ ${cargo.taxa_inscricao || "0.00"}`,
      onConfirm,
    });
  }

  public static forCronogramaStage(
    etapa: EtapaPreviewSnapshot,
    index: number,
    verb: DestructiveVerb,
    onConfirm: () => void
  ): DeletionConfirmationRequest {
    const ini = (etapa.inicio_local || "").replace("T", " ") || "(Não definido)";
    const fim = (etapa.fim_local || "").replace("T", " ") || "(Não definido)";
    return new DeletionConfirmationRequest({
      verb,
      categoryLabel: "Etapa do Cronograma",
      identifier: etapa.codigo_etapa || `ETAPA #${index + 1}`,
      title: etapa.titulo || `Etapa #${index + 1}`,
      details: `Janela configurada: de ${ini} até ${fim} (America/Sao_Paulo)`,
      onConfirm,
    });
  }

  public static forCandidateVerificationItem(params: {
    itemType: "FOTO" | "DOCUMENTO";
    sha256: string;
    docSubtypeLabel?: string;
    onConfirm: () => void;
  }): DeletionConfirmationRequest {
    const isPhoto = params.itemType === "FOTO";
    return new DeletionConfirmationRequest({
      verb: "Remover",
      categoryLabel: isPhoto ? "Foto do Candidato" : "Documento Oficial com Foto",
      identifier: isPhoto ? "FOTO-PERFIL" : params.docSubtypeLabel || "DOC-IDENTIDADE",
      title: isPhoto
        ? "Foto de Identificação do Painel do Candidato"
        : `Documento Oficial com Foto (${params.docSubtypeLabel || "Identidade"})`,
      details:
        `Hash SHA-256 do arquivo vinculado: ${params.sha256.slice(0, 24)}... • ` +
        `Ao remover este item, seu selo 'Candidato Verificado' ficará pendente até novo envio.`,
      onConfirm: params.onConfirm,
    });
  }
}
