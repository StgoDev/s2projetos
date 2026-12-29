/**
 * Contratos de domínio, fallback institucional SSR e construtor OOP de links UTM
 * do Módulo de Marketing, Notícias & Inteligência de Tráfego (Regra 05 — SOLID).
 */

export interface CompromissoInstitucionalItem {
  titulo: string;
  descricao: string;
}

export interface MarketingInstitucionalInfo {
  nome_fantasia: string;
  razao_social: string;
  cnpj: string;
  cidade_uf: string;
  email_institucional: string;
  email_suporte_candidato: string;
  telefone_whatsapp: string;
  horario_atendimento_brt: string;
  hero_tag_padrao: string;
  hero_titulo_padrao: string;
  hero_descricao_padrao: string;
  compromissos_padrao: CompromissoInstitucionalItem[];
  seo_titulo: string;
  seo_descricao: string;
}

export interface MarketingFerramentasTrafego {
  gtm_container_id: string;
  ga4_measurement_id: string;
  meta_pixel_id: string;
  google_ads_id: string;
  linkedin_partner_id: string;
  clarity_project_id: string;
  banner_consentimento_ativo: boolean;
  possui_tags_ativas: boolean;
}

export interface CertameVinculadoResumo {
  codigo: string;
  slug: string;
  titulo: string;
  numero_edital: string;
  orgao_sigla: string;
  visivel_externamente: boolean;
}

export interface PublicacaoMarketingItem {
  id: string;
  titulo: string;
  slug: string;
  categoria: string;
  categoria_label: string;
  selo_editorial: string;
  resumo_hero: string;
  conteudo_completo: string;
  posicao_vitrine: "HERO_DESTAQUE" | "HERO_NOTICIA" | "PORTAL_NOTICIAS" | string;
  posicao_vitrine_label: string;
  cta_texto: string;
  cta_url: string;
  utm_campaign: string;
  possui_imagem_social?: boolean;
  imagem_social_sha256?: string;
  imagem_social_mime?: string;
  imagem_social_alt?: string;
  imagem_social_url?: string;
  imagem_social_preview_url?: string;
  ordem_prioridade: number;
  visivel_externamente: boolean;
  ocultado_motivo: string;
  esta_ativa_agora: boolean;
  publicar_em_iso: string;
  data_publicacao_brt: string;
  hora_publicacao_brt: string;
  data_hora_publicacao_brt: string;
  expirar_em_iso: string;
  expirar_data_brt: string;
  expirar_data_hora_brt: string;
  certame_vinculado: CertameVinculadoResumo | null;
}

export interface MarketingVitrineResponse {
  modo_preview: boolean;
  institucional: MarketingInstitucionalInfo;
  ferramentas_trafego: MarketingFerramentasTrafego;
  destaques_hero: PublicacaoMarketingItem[];
  noticias_hero: PublicacaoMarketingItem[];
  total_noticias_ativas: number;
}

export interface MarketingTrafficSummary {
  janela_dias: number;
  visitas_vitrine: number;
  cliques_hero: number;
  leituras_noticias: number;
  leituras_editais: number;
  inicios_inscricao: number;
  solicitacoes_b2g: number;
  canais_origem: Array<{ utm_source: string; utm_medium: string; eventos: number }>;
  campanhas_utm: Array<{ utm_campaign: string; utm_source: string; eventos: number }>;
  dispositivos: { mobile: number; desktop: number };
}

export interface SolicitacaoPropostaB2gItem {
  id: string;
  protocolo: string;
  orgao_nome: string;
  municipio_uf: string;
  nome_contato: string;
  cargo_contato: string;
  email_institucional: string;
  telefone: string;
  escopo_demanda: string;
  utm_source: string;
  utm_campaign: string;
  status: string;
  status_label: string;
  observacao_interna: string;
  atendido_por_id: string;
  data_brt: string;
  hora_brt: string;
  data_hora_brt: string;
}

export interface MarketingGestaoPanorama {
  institucional: MarketingInstitucionalInfo;
  ferramentas_trafego: MarketingFerramentasTrafego;
  publicacoes: PublicacaoMarketingItem[];
  trafego_30d: MarketingTrafficSummary;
  solicitacoes_b2g: {
    contadores: { novas: number; em_atendimento: number; total: number };
    items: SolicitacaoPropostaB2gItem[];
  };
  certames_disponiveis: Array<{
    codigo: string;
    slug: string;
    titulo: string;
    status: string;
    visivel_externamente: boolean;
  }>;
}

export const DEFAULT_MARKETING_VITRINE: MarketingVitrineResponse = {
  modo_preview: false,
  institucional: {
    nome_fantasia: "S2 Projetos",
    razao_social: "S2 PROJETOS E SERVICOS LTDA",
    cnpj: "",
    cidade_uf: "Teresina / PI",
    email_institucional: "contato@s2projetos.com.br",
    email_suporte_candidato: "atendimento@s2projetos.com.br",
    telefone_whatsapp: "",
    horario_atendimento_brt:
      "Segunda a sexta-feira, das 08h às 18h (Horário Oficial de Brasília)",
    hero_tag_padrao:
      "S2 Projetos • Organização de Concursos Públicos e Processos Seletivos",
    hero_titulo_padrao:
      "Capacidade técnica, segurança jurídica e organização completa para seleções públicas.",
    hero_descricao_padrao:
      "Conduzimos todas as etapas do certame — da elaboração do edital ao resultado final homologado — com equipe especializada, rigor legal, cumprimento estrito de prazos e atendimento transparente aos candidatos e órgãos contratantes.",
    compromissos_padrao: [
      {
        titulo: "Gestão Completa da Demanda",
        descricao:
          "Estrutura preparada para planejar, receber inscrições, aplicar avaliações, julgar recursos e entregar o resultado pronto para convocação.",
      },
      {
        titulo: "Impessoalidade e Rigor Avaliativo",
        descricao:
          "Bancas qualificadas por área de atuação e correção sem identificação do candidato, assegurando igualdade de condições a todos os participantes.",
      },
      {
        titulo: "Sigilo e Conformidade Legal",
        descricao:
          "Publicações oficiais com código de autenticidade e guarda protegida de documentos e laudos médicos em conformidade com a LGPD.",
      },
    ],
    seo_titulo: "S2 Projetos — Gestão de Concursos Públicos e Processos Seletivos",
    seo_descricao:
      "S2 Projetos (s2projetos.com.br): planejamento, organização e execução completa de Concursos Públicos e Processos Seletivos, com segurança jurídica, transparência e conformidade com a LGPD.",
  },
  ferramentas_trafego: {
    gtm_container_id: "",
    ga4_measurement_id: "",
    meta_pixel_id: "",
    google_ads_id: "",
    linkedin_partner_id: "",
    clarity_project_id: "",
    banner_consentimento_ativo: true,
    possui_tags_ativas: false,
  },
  destaques_hero: [],
  noticias_hero: [],
  total_noticias_ativas: 0,
};

export interface UtmChannelPreset {
  readonly label: string;
  readonly source: string;
  readonly medium: string;
}

export const UTM_CHANNEL_PRESETS: ReadonlyArray<UtmChannelPreset> = [
  { label: "Instagram (Feed / Stories)", source: "instagram", medium: "social_cpc" },
  { label: "WhatsApp Divulgação", source: "whatsapp", medium: "mensagem_direta" },
  { label: "Google Ads (Busca)", source: "google", medium: "cpc" },
  { label: "LinkedIn (Gestores B2G)", source: "linkedin", medium: "b2g_institucional" },
  { label: "Portal Regional / Imprensa", source: "imprensa_local", medium: "referral" },
];

export class UtmLinkBuilder {
  static buildTrackedUrl(params: {
    siteOrigin: string;
    targetPath: string;
    source: string;
    medium: string;
    campaign: string;
  }): string {
    const cleanOrigin = (params.siteOrigin || "https://s2projetos.com.br").replace(/\/+$/, "");
    const path = params.targetPath.startsWith("http")
      ? params.targetPath
      : `${cleanOrigin}${params.targetPath.startsWith("/") ? "" : "/"}${params.targetPath}`;
    const url = new URL(path);
    if (params.source.trim()) url.searchParams.set("utm_source", params.source.trim());
    if (params.medium.trim()) url.searchParams.set("utm_medium", params.medium.trim());
    if (params.campaign.trim()) url.searchParams.set("utm_campaign", params.campaign.trim());
    return url.toString();
  }
}
