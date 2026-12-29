"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import AsyncActionButton from "@/components/AsyncActionButton";
import ClearableInput from "@/components/ClearableInput";
import MarketingPublicationEditor, {
  type SavePublicationPayload,
} from "@/components/marketing/MarketingPublicationEditor";
import MarketingUtmShareModal from "@/components/marketing/MarketingUtmShareModal";
import ProcessingNoticeBar from "@/components/ProcessingNoticeBar";
import ResponsiveTable from "@/components/ResponsiveTable";
import SuspendedNotice from "@/components/SuspendedNotice";
import {
  type MarketingFerramentasTrafego,
  type MarketingGestaoPanorama,
  type MarketingInstitucionalInfo,
  type PublicacaoMarketingItem,
  type SolicitacaoPropostaB2gItem,
} from "@/domain/marketing/MarketingTypes";
import { SystemNotice } from "@/domain/ui/SystemNotice";
import { useAsyncAction } from "@/hooks/useAsyncAction";

type MarketingTabKey = "HERO_NOTICIAS" | "DADOS_EMPRESA" | "TRAFEGO_FERRAMENTAS" | "LEADS_B2G";

interface ConfirmDestructiveTarget {
  kind: "OCULTAR_PUB" | "ARQUIVAR_PUB" | "ARQUIVAR_B2G";
  pub?: PublicacaoMarketingItem;
  lead?: SolicitacaoPropostaB2gItem;
}

interface Props {
  initialPanorama: MarketingGestaoPanorama;
  canEdit: boolean;
}

export default function GestaoMarketingClient({ initialPanorama, canEdit }: Props) {
  const { opState, isBusy, isActionBusy, runAction } = useAsyncAction();
  const [activeTab, setActiveTab] = useState<MarketingTabKey>("HERO_NOTICIAS");

  const [publicacoes, setPublicacoes] = useState<PublicacaoMarketingItem[]>(
    initialPanorama.publicacoes
  );
  const [inst, setInst] = useState<MarketingInstitucionalInfo>(initialPanorama.institucional);
  const [ferramentas, setFerramentas] = useState<MarketingFerramentasTrafego>(
    initialPanorama.ferramentas_trafego
  );
  const [leadsB2g, setLeadsB2g] = useState<SolicitacaoPropostaB2gItem[]>(
    initialPanorama.solicitacoes_b2g.items
  );
  const [novasB2gCount, setNovasB2gCount] = useState<number>(
    initialPanorama.solicitacoes_b2g.contadores.novas
  );

  const [msg, setMsg] = useState("");
  const [erro, setErro] = useState("");
  const [ajudaNotice, setAjudaNotice] = useState<SystemNotice | null>(null);

  // Filtro de busca de publicações
  const [filtroPub, setFiltroPub] = useState("");

  // Visão dedicada sob demanda para Criar ou Editar Notícia/Campanha (fechada por padrão)
  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: PublicacaoMarketingItem | null;
    autoExpandImage: boolean;
  }>({ open: false, item: null, autoExpandImage: false });

  // Modal de confirmação explícita para Tornar indisponível / Arquivar (Regra 05 §2)
  const [confirmTarget, setConfirmTarget] = useState<ConfirmDestructiveTarget | null>(null);
  const [motivoConfirm, setMotivoConfirm] = useState(
    "Ajuste editorial ou encerramento de vigência da campanha."
  );

  // Construtor rápido de Links UTM + Prévia Social para campanha/notícia selecionada
  const [utmModalPub, setUtmModalPub] = useState<PublicacaoMarketingItem | null>(null);

  function abrirNovaPublicacao() {
    setActiveTab("HERO_NOTICIAS");
    setEditorState({ open: true, item: null, autoExpandImage: false });
  }

  function abrirEdicaoPublicacao(p: PublicacaoMarketingItem, autoExpandImage = false) {
    setActiveTab("HERO_NOTICIAS");
    setEditorState({ open: true, item: p, autoExpandImage });
  }

  function fecharEditorPublicacao() {
    setEditorState({ open: false, item: null, autoExpandImage: false });
  }

  async function recarregarPanoramaSilencioso(queryTerm = filtroPub) {
    const qs = queryTerm.trim() ? `?q=${encodeURIComponent(queryTerm.trim())}` : "";
    const resp = await fetch(`/api/gestao/proxy/marketing/${qs}`, { cache: "no-store" });
    if (resp.ok) {
      const data = (await resp.json()) as MarketingGestaoPanorama;
      setPublicacoes(data.publicacoes);
      setLeadsB2g(data.solicitacoes_b2g.items);
      setNovasB2gCount(data.solicitacoes_b2g.contadores.novas);
    }
  }

  async function handleFiltrarPublicacoes(e: FormEvent) {
    e.preventDefault();
    await runAction(
      "mkt-filtrar-pubs",
      "Pesquisando notícias e campanhas do Hero",
      async () => {
        try {
          await recarregarPanoramaSilencioso(filtroPub);
          return true;
        } catch {
          setErro("Erro ao filtrar publicações de marketing.");
          return false;
        }
      }
    );
  }

  async function executarSalvarPublicacao(payload: SavePublicationPayload) {
    setErro("");
    setMsg("");
    const endpoint = payload.editingPubId
      ? `/api/gestao/proxy/marketing/publicacoes/${encodeURIComponent(payload.editingPubId)}`
      : "/api/gestao/proxy/marketing/publicacoes";
    const method = payload.editingPubId ? "PUT" : "POST";

    await runAction(
      "mkt-salvar-pub",
      payload.editingPubId
        ? "Atualizando destaque/notícia e revalidando vitrine pública"
        : "Publicando novo conteúdo no palco do Hero e portal de notícias",
      async () => {
        try {
          const resp = await fetch(endpoint, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              titulo: payload.titulo,
              categoria: payload.categoria,
              selo_editorial: payload.selo_editorial,
              resumo_hero: payload.resumo_hero,
              conteudo_completo: payload.conteudo_completo,
              posicao_vitrine: payload.posicao_vitrine,
              certame_codigo: payload.certame_codigo,
              cta_texto: payload.cta_texto,
              cta_url: payload.cta_url,
              utm_campaign: payload.utm_campaign,
              imagem_social_sha256: payload.imagem_social_sha256,
              imagem_social_alt: payload.imagem_social_alt,
              remover_imagem_social: payload.remover_imagem_social,
              ordem_prioridade: payload.ordem_prioridade,
              visivel_externamente: payload.visivel_externamente,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível salvar a publicação de marketing.");
            return false;
          }
          fecharEditorPublicacao();
          await recarregarPanoramaSilencioso();
          setMsg(
            `Publicação "${data.titulo}" salva com sucesso e vitrine pública sincronizada.`
          );
          return true;
        } catch {
          setErro("Falha de comunicação ao salvar publicação.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function handleLiberarPublicacao(pub: PublicacaoMarketingItem) {
    setErro("");
    setMsg("");
    await runAction(
      `mkt-liberar-${pub.id}`,
      `Liberando "${pub.titulo}" na vitrine pública e no Hero`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/marketing/publicacoes/${encodeURIComponent(pub.id)}/visibilidade`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                visivel_externamente: true,
                motivo: "Liberação autorizada pela equipe de comunicação.",
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao liberar publicação.");
            return false;
          }
          await recarregarPanoramaSilencioso();
          setMsg(`Publicação "${pub.titulo}" disponível no portal público.`);
          return true;
        } catch {
          setErro("Erro de conexão ao liberar publicação.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function handleExecutarConfirmacaoDestrutiva() {
    if (!confirmTarget) return;
    const motivoLimpo = motivoConfirm.trim();
    if (motivoLimpo.length < 6) {
      setErro("Informe um motivo com pelo menos 6 caracteres para registro na auditoria.");
      return;
    }
    const alvo = confirmTarget;
    setConfirmTarget(null);
    setErro("");
    setMsg("");

    if (alvo.kind === "OCULTAR_PUB" && alvo.pub) {
      const pub = alvo.pub;
      await runAction(
        `mkt-ocultar-${pub.id}`,
        `Tornando indisponível a publicação "${pub.titulo}"`,
        async () => {
          try {
            const resp = await fetch(
              `/api/gestao/proxy/marketing/publicacoes/${encodeURIComponent(pub.id)}/visibilidade`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  visivel_externamente: false,
                  motivo: motivoLimpo,
                }),
              }
            );
            const data = await resp.json();
            if (!resp.ok) {
              setErro(data?.detail || "Não foi possível tornar a publicação indisponível.");
              return false;
            }
            await recarregarPanoramaSilencioso();
            setMsg(`Publicação "${pub.titulo}" marcada como indisponível ao público externo.`);
            return true;
          } catch {
            setErro("Erro de conexão ao alterar disponibilidade.");
            return false;
          }
        },
        { refreshOnSuccess: true }
      );
      return;
    }

    if (alvo.kind === "ARQUIVAR_PUB" && alvo.pub) {
      const pub = alvo.pub;
      await runAction(
        `mkt-arq-${pub.id}`,
        `Arquivando publicação "${pub.titulo}" na trilha de auditoria`,
        async () => {
          try {
            const resp = await fetch(
              `/api/gestao/proxy/marketing/publicacoes/${encodeURIComponent(pub.id)}/arquivar`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ motivo: motivoLimpo }),
              }
            );
            const data = await resp.json();
            if (!resp.ok) {
              setErro(data?.detail || "Falha ao arquivar publicação.");
              return false;
            }
            await recarregarPanoramaSilencioso();
            setMsg(`Publicação "${pub.titulo}" arquivada com sucesso.`);
            return true;
          } catch {
            setErro("Erro de comunicação ao arquivar publicação.");
            return false;
          }
        },
        { refreshOnSuccess: true }
      );
      return;
    }

    if (alvo.kind === "ARQUIVAR_B2G" && alvo.lead) {
      const lead = alvo.lead;
      await handleAtualizarStatusB2g(lead.id, "ARQUIVADA", motivoLimpo);
    }
  }

  async function handleSalvarConfiguracaoGeral(e: FormEvent) {
    e.preventDefault();
    setErro("");
    setMsg("");
    await runAction(
      "mkt-salvar-config",
      "Salvando informações oficiais da empresa, tags de tráfego e revalidando vitrine",
      async () => {
        try {
          const resp = await fetch("/api/gestao/proxy/marketing/configuracao", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...inst,
              ...ferramentas,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Não foi possível salvar a configuração de marketing.");
            return false;
          }
          setInst(data.institucional);
          setFerramentas(data.ferramentas_trafego);
          setMsg(
            "Informações oficiais da empresa e configurações de ferramentas de tráfego atualizadas na vitrine pública."
          );
          return true;
        } catch {
          setErro("Erro de conexão ao salvar configurações.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  async function handleAtualizarStatusB2g(
    solId: string,
    novoStatus: string,
    observacao = ""
  ) {
    setErro("");
    setMsg("");
    await runAction(
      `b2g-st-${solId}-${novoStatus}`,
      `Atualizando solicitação institucional para ${novoStatus}`,
      async () => {
        try {
          const resp = await fetch(
            `/api/gestao/proxy/marketing/solicitacoes-b2g/${encodeURIComponent(solId)}/status`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                novo_status: novoStatus,
                observacao_interna: observacao,
              }),
            }
          );
          const data = await resp.json();
          if (!resp.ok) {
            setErro(data?.detail || "Falha ao atualizar status da solicitação B2G.");
            return false;
          }
          await recarregarPanoramaSilencioso();
          setMsg(`Solicitação ${data.protocolo} atualizada para ${data.status_label}.`);
          return true;
        } catch {
          setErro("Erro de conexão ao atualizar solicitação B2G.");
          return false;
        }
      },
      { refreshOnSuccess: true }
    );
  }

  function abrirAjudaMarketing() {
    setAjudaNotice(
      SystemNotice.help(
        "Este console controla os elementos do banner principal (.hero-banner) na página inicial, o portal /noticias, os dados oficiais da empresa e o rastreamento de tráfego sob LGPD.",
        {
          title: "Como operar o Palco do Hero, Notícias e Ferramentas de Tráfego",
          guidance:
            "1) 'Destaque Principal do Hero (Esquerda)' ocupa a chamada principal de http://localhost:3000/. 2) 'Mural de Notícias do Hero (Direita)' alimenta o quadro lateral 'Notícias & Comunicados' e a página /noticias. 3) Quando não há campanha ativa, o Hero exibe automaticamente os textos padrão definidos na aba 'Informações Oficiais da Empresa'. 4) Use 'Gerar Links UTM' para criar URLs rastreáveis para Instagram, WhatsApp, Google Ads e LinkedIn.",
        }
      )
    );
  }

  const trafego = initialPanorama.trafego_30d;
  const siteOrigin =
    typeof window !== "undefined" ? window.location.origin : "https://s2projetos.com.br";

  const activeHeroPubs = publicacoes.filter(
    (p) => p.esta_ativa_agora && p.posicao_vitrine !== "PORTAL_NOTICIAS"
  );
  const activeDestaquesEsq = activeHeroPubs.filter(
    (p) => p.posicao_vitrine === "HERO_DESTAQUE"
  );
  const palcoEsquerdoAtual =
    activeDestaquesEsq.length > 0 ? activeDestaquesEsq[0] : activeHeroPubs[0] || null;

  return (
    <div>
      <ProcessingNoticeBar state={opState} />

      <SuspendedNotice
        notice={
          SystemNotice.fromErrorOrSuccess({
            error: erro,
            success: msg,
            errorOptions: { title: "Atenção no Módulo de Marketing" },
            successOptions: { title: "Alteração de Marketing Homologada" },
          }) || ajudaNotice
        }
        onDismiss={() => {
          setErro("");
          setMsg("");
          setAjudaNotice(null);
        }}
      />

      {/* Modal de Confirmação Obrigatória para Tornar Indisponível / Arquivar (Regra 05 §2) */}
      {confirmTarget ? (
        <div
          className="confirm-modal-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mkt-confirm-title"
          aria-describedby="mkt-confirm-desc"
        >
          <div className="confirm-modal-box" style={{ maxWidth: "560px" }}>
            <h2 id="mkt-confirm-title" style={{ marginTop: 0, color: "#991b1b" }}>
              {confirmTarget.kind === "OCULTAR_PUB"
                ? "Tornar Publicação Indisponível na Vitrine Pública?"
                : "Confirmar Arquivamento deste Registro?"}
            </h2>
            <p id="mkt-confirm-desc" style={{ margin: "0.35rem 0 0.75rem" }}>
              Confirme os dados do item abaixo antes de efetivar a operação (registrada na trilha
              de auditoria):
            </p>

            <div className="confirm-modal-target" style={{ fontSize: "0.88rem" }}>
              {confirmTarget.pub ? (
                <>
                  <div>
                    <strong>Título:</strong> {confirmTarget.pub.titulo}
                  </div>
                  <div>
                    <strong>Posição:</strong> {confirmTarget.pub.posicao_vitrine_label}
                  </div>
                  <div>
                    <strong>Slug / Rota:</strong> <code>/noticias/{confirmTarget.pub.slug}</code>
                  </div>
                </>
              ) : confirmTarget.lead ? (
                <>
                  <div>
                    <strong>Protocolo:</strong> <code>{confirmTarget.lead.protocolo}</code>
                  </div>
                  <div>
                    <strong>Órgão Público:</strong> {confirmTarget.lead.orgao_nome} (
                    {confirmTarget.lead.municipio_uf})
                  </div>
                </>
              ) : null}
            </div>

            <div className="form-field" style={{ marginTop: "0.75rem" }}>
              <label htmlFor="mkt-motivo-confirm" className="form-label">
                Motivo Administrativo *
              </label>
              <input
                id="mkt-motivo-confirm"
                type="text"
                className="form-input"
                value={motivoConfirm}
                onChange={(e) => setMotivoConfirm(e.target.value)}
              />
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
                autoFocus
                onClick={() => setConfirmTarget(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn-danger-solid"
                onClick={() => {
                  void handleExecutarConfirmacaoDestrutiva();
                }}
              >
                {confirmTarget.kind === "OCULTAR_PUB"
                  ? "Confirmar e Tornar Indisponível"
                  : "Confirmar Arquivamento"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal Construtor de Links Rastreados UTM + Prévia de Metadados Sociais */}
      <MarketingUtmShareModal
        pub={utmModalPub}
        siteOrigin={siteOrigin}
        canEdit={canEdit}
        onClose={() => setUtmModalPub(null)}
        onCopiedLink={(channelLabel) => {
          setMsg(`Link UTM de ${channelLabel} copiado para a área de transferência.`);
          setUtmModalPub(null);
        }}
        onOpenEditorImageSection={(targetPub) => {
          setUtmModalPub(null);
          abrirEdicaoPublicacao(targetPub, true);
        }}
      />

      {/* Abas Operacionais do Console de Marketing */}
      <div
        role="tablist"
        aria-label="Seções do módulo de marketing e comunicação"
        className="card"
        style={{
          padding: "0.75rem 1rem",
          marginBottom: "1rem",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.65rem",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "HERO_NOTICIAS" && !editorState.open}
            className={
              activeTab === "HERO_NOTICIAS" && !editorState.open
                ? "btn-solid-brand"
                : "btn-outline-brand"
            }
            onClick={() => {
              fecharEditorPublicacao();
              setActiveTab("HERO_NOTICIAS");
            }}
          >
            Publicações &amp; Vitrine ({publicacoes.length})
          </button>

          {canEdit ? (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "HERO_NOTICIAS" && editorState.open}
              className={
                activeTab === "HERO_NOTICIAS" && editorState.open
                  ? "btn-solid-brand"
                  : "btn-outline-brand"
              }
              onClick={abrirNovaPublicacao}
            >
              {editorState.open && editorState.item
                ? "✎ Editando Publicação"
                : "+ Nova Notícia / Campanha"}
            </button>
          ) : null}

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "DADOS_EMPRESA"}
            className={activeTab === "DADOS_EMPRESA" ? "btn-solid-brand" : "btn-outline-brand"}
            onClick={() => {
              fecharEditorPublicacao();
              setActiveTab("DADOS_EMPRESA");
            }}
          >
            Informações Oficiais da Empresa
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "TRAFEGO_FERRAMENTAS"}
            className={
              activeTab === "TRAFEGO_FERRAMENTAS" ? "btn-solid-brand" : "btn-outline-brand"
            }
            onClick={() => {
              fecharEditorPublicacao();
              setActiveTab("TRAFEGO_FERRAMENTAS");
            }}
          >
            Tráfego, UTMs &amp; Ferramentas
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "LEADS_B2G"}
            className={activeTab === "LEADS_B2G" ? "btn-solid-brand" : "btn-outline-brand"}
            onClick={() => {
              fecharEditorPublicacao();
              setActiveTab("LEADS_B2G");
            }}
          >
            Órgãos Públicos B2G ({novasB2gCount > 0 ? `${novasB2gCount} nova(s)` : leadsB2g.length})
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
          <a
            href="/?preview_marketing=1"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-outline-brand"
          >
            Prévia SSR na Home ↗
          </a>
          <button
            type="button"
            className="btn-help-inline"
            onClick={abrirAjudaMarketing}
          >
            <span className="btn-help-badge" aria-hidden="true">
              ?
            </span>
            <span>Ajuda?</span>
          </button>
        </div>
      </div>

      {/* ABA 1: Visão Dedicada do Editor (quando selecionado) OU Lista Limpa de Publicações */}
      {activeTab === "HERO_NOTICIAS" && editorState.open && canEdit ? (
        <MarketingPublicationEditor
          key={
            editorState.item
              ? `${editorState.item.id}-${editorState.autoExpandImage ? "img" : "std"}`
              : "new-publication"
          }
          initialItem={editorState.item}
          autoExpandImageSection={editorState.autoExpandImage}
          institucional={inst}
          existingPublications={publicacoes}
          certamesDisponiveis={initialPanorama.certames_disponiveis}
          siteOrigin={siteOrigin}
          isBusy={isBusy}
          isSaving={isActionBusy("mkt-salvar-pub")}
          onCancel={fecharEditorPublicacao}
          onSave={executarSalvarPublicacao}
          onError={(m) => setErro(m)}
        />
      ) : null}

      {activeTab === "HERO_NOTICIAS" && !editorState.open ? (
        <div className="card">
          <div className="edital-card-header" style={{ marginBottom: "0.9rem" }}>
            <div>
              <h2 style={{ margin: 0 }}>
                Publicações do Palco Principal (.hero-banner) e Portal de Notícias
              </h2>
              <p className="form-hint" style={{ margin: "0.2rem 0 0" }}>
                Consulte, gerencie a disponibilidade externa, gere links rastreados (UTM) com
                metadados de redes sociais ou selecione uma opção para criar/editar.
              </p>
            </div>
            {canEdit ? (
              <button
                type="button"
                className="btn-solid-brand"
                onClick={abrirNovaPublicacao}
              >
                + Nova Notícia / Campanha
              </button>
            ) : null}
          </div>

          {/* Resumo Visual Compacto do que está no Ar no .hero-banner agora */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
              gap: "0.75rem",
              marginBottom: "1rem",
            }}
          >
            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "0.7rem 0.9rem",
                backgroundColor: "var(--bg)",
              }}
            >
              <div
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  color: "var(--primary)",
                  marginBottom: "0.2rem",
                }}
              >
                No Ar • Destaque Principal (Esquerda do Hero)
              </div>
              <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--navy-900)" }}>
                {palcoEsquerdoAtual
                  ? palcoEsquerdoAtual.titulo
                  : "Apresentação Institucional Padrão (Fallback)"}
              </div>
            </div>

            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: "8px",
                padding: "0.7rem 0.9rem",
                backgroundColor: "var(--bg)",
              }}
            >
              <div
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  color: "var(--primary)",
                  marginBottom: "0.2rem",
                }}
              >
                No Ar • Mural de Notícias (Direita do Hero)
              </div>
              <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--navy-900)" }}>
                {activeHeroPubs.length > 0
                  ? `${Math.min(4, activeHeroPubs.length)} notícia(s)/comunicado(s) ativo(s) no mural`
                  : "Compromissos Institucionais Padrão (Fallback)"}
              </div>
            </div>
          </div>

          {/* Busca Rápida */}
          <form
            onSubmit={handleFiltrarPublicacoes}
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.55rem",
              marginBottom: "0.95rem",
              alignItems: "center",
            }}
          >
            <div style={{ flex: "1 1 300px" }}>
              <ClearableInput
                type="text"
                placeholder="Buscar por título, selo, slug ou código do edital..."
                value={filtroPub}
                disabled={isBusy}
                clearLabel="Limpar busca de publicações"
                onValueChange={(v) => setFiltroPub(v)}
                onClear={() => {
                  setFiltroPub("");
                  void runAction("mkt-clear-pub", "Restaurando lista de publicações", async () => {
                    await recarregarPanoramaSilencioso("");
                    return true;
                  });
                }}
              />
            </div>
            <AsyncActionButton
              type="submit"
              className="btn-outline-brand"
              anyBusy={isBusy}
              loading={isActionBusy("mkt-filtrar-pubs")}
              loadingLabel="Buscando..."
            >
              Filtrar
            </AsyncActionButton>
          </form>

          {publicacoes.length === 0 ? (
            <p className="form-hint">
              Nenhuma notícia ou campanha cadastrada no momento. Enquanto não houver campanha ativa,
              o <code>.hero-banner</code> na Home exibe automaticamente a apresentação institucional
              padrão da empresa.
            </p>
          ) : (
            <ResponsiveTable ariaLabel="Notícias e campanhas do Hero">
              <table className="data-table data-table-stacked">
                <caption>Destaques do Hero e comunicados gerenciados pelo Marketing</caption>
                <thead>
                  <tr>
                    <th scope="col">Posição no Hero</th>
                    <th scope="col">Título &amp; Vínculo</th>
                    <th scope="col">Data (BRT)</th>
                    <th scope="col">Situação Externa</th>
                    <th scope="col">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {publicacoes.map((p) => (
                    <tr key={p.id}>
                      <td data-label="Posição no Hero">
                        <div style={{ fontWeight: 700, fontSize: "0.84rem" }}>
                          {p.posicao_vitrine === "HERO_DESTAQUE"
                            ? "★ Destaque Principal (Esq.)"
                            : p.posicao_vitrine === "HERO_NOTICIA"
                              ? "📰 Mural do Hero (Dir.)"
                              : "Portal /noticias"}
                        </div>
                        <div className="form-hint">Prioridade #{p.ordem_prioridade}</div>
                      </td>

                      <td data-label="Título & Vínculo">
                        <strong>{p.titulo}</strong>
                        <div className="form-hint">
                          Selo: {p.selo_editorial}
                          {p.certame_vinculado
                            ? ` • Edital ${p.certame_vinculado.codigo}`
                            : ""}
                          {p.possui_imagem_social
                            ? " • 🖼 Imagem Social Ativa"
                            : " • Sem imagem (opcional)"}
                        </div>
                      </td>

                      <td data-label="Data (BRT)">
                        <div>{p.data_publicacao_brt}</div>
                        <div className="form-hint">{p.hora_publicacao_brt} BRT</div>
                      </td>

                      <td data-label="Situação Externa">
                        <span className={p.esta_ativa_agora ? "badge-status" : "badge-warn"}>
                          {p.esta_ativa_agora
                            ? "● Disponível no Portal"
                            : "⊘ Indisponível"}
                        </span>
                      </td>

                      <td data-label="Ações">
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                          <a
                            href={`/noticias/${p.slug}?preview=1`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-outline-brand"
                            style={{ fontSize: "0.76rem", padding: "0.26rem 0.55rem" }}
                          >
                            Prévia ↗
                          </a>
                          <button
                            type="button"
                            className="btn-outline-brand"
                            style={{ fontSize: "0.76rem", padding: "0.26rem 0.55rem" }}
                            onClick={() => setUtmModalPub(p)}
                          >
                            Links UTM
                          </button>

                          {canEdit ? (
                            <>
                              <button
                                type="button"
                                className="btn-outline-brand"
                                style={{ fontSize: "0.76rem", padding: "0.26rem 0.55rem" }}
                                onClick={() => abrirEdicaoPublicacao(p)}
                              >
                                Editar
                              </button>

                              {p.visivel_externamente ? (
                                <button
                                  type="button"
                                  className="btn-danger-outline"
                                  style={{ fontSize: "0.76rem", padding: "0.26rem 0.55rem" }}
                                  onClick={() => setConfirmTarget({ kind: "OCULTAR_PUB", pub: p })}
                                >
                                  Tornar indisponível
                                </button>
                              ) : (
                                <AsyncActionButton
                                  type="button"
                                  className="btn-solid-brand"
                                  style={{ fontSize: "0.76rem", padding: "0.26rem 0.55rem" }}
                                  anyBusy={isBusy}
                                  loading={isActionBusy(`mkt-liberar-${p.id}`)}
                                  loadingLabel="Liberando..."
                                  onClick={() => {
                                    void handleLiberarPublicacao(p);
                                  }}
                                >
                                  ✓ Liberar
                                </AsyncActionButton>
                              )}

                              <button
                                type="button"
                                className="btn-danger-outline"
                                style={{ fontSize: "0.76rem", padding: "0.26rem 0.55rem" }}
                                onClick={() => setConfirmTarget({ kind: "ARQUIVAR_PUB", pub: p })}
                              >
                                Arquivar
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </div>
      ) : null}

      {/* ABA 2: Informações Oficiais da Empresa & Fallback Institucional do Hero */}
      {activeTab === "DADOS_EMPRESA" ? (
        <form className="card" onSubmit={handleSalvarConfiguracaoGeral}>
          <h2 style={{ marginTop: 0 }}>
            Informações Oficiais da Empresa &amp; Apresentação Padrão do Hero
          </h2>
          <p className="form-hint" style={{ marginTop: 0 }}>
            Estes dados alimentam automaticamente o cabeçalho, a seção institucional, o rodapé
            oficial, o Schema.org JSON-LD do Google e o texto padrão do <code>.hero-banner</code>{" "}
            quando nenhuma campanha temporária estiver destacada.
          </p>

          <div className="form-grid-12">
            <div className="form-field col-4">
              <label htmlFor="cfg-fantasia" className="form-label">
                Nome Fantasia *
              </label>
              <input
                id="cfg-fantasia"
                type="text"
                required
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.nome_fantasia}
                onChange={(e) => setInst((p) => ({ ...p, nome_fantasia: e.target.value }))}
              />
            </div>

            <div className="form-field col-5">
              <label htmlFor="cfg-razao" className="form-label">
                Razão Social
              </label>
              <input
                id="cfg-razao"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.razao_social}
                onChange={(e) => setInst((p) => ({ ...p, razao_social: e.target.value }))}
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="cfg-cnpj" className="form-label">
                CNPJ Oficial
              </label>
              <input
                id="cfg-cnpj"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                placeholder="00.000.000/0001-00"
                value={inst.cnpj}
                onChange={(e) => setInst((p) => ({ ...p, cnpj: e.target.value }))}
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="cfg-cidade" className="form-label">
                Cidade / UF (Sede)
              </label>
              <input
                id="cfg-cidade"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.cidade_uf}
                onChange={(e) => setInst((p) => ({ ...p, cidade_uf: e.target.value }))}
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="cfg-email-inst" className="form-label">
                E-mail Institucional (Órgãos)
              </label>
              <input
                id="cfg-email-inst"
                type="email"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.email_institucional}
                onChange={(e) => setInst((p) => ({ ...p, email_institucional: e.target.value }))}
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="cfg-email-sup" className="form-label">
                E-mail Atendimento Candidato
              </label>
              <input
                id="cfg-email-sup"
                type="email"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.email_suporte_candidato}
                onChange={(e) =>
                  setInst((p) => ({ ...p, email_suporte_candidato: e.target.value }))
                }
              />
            </div>

            <div className="form-field col-3">
              <label htmlFor="cfg-tel" className="form-label">
                Telefone / WhatsApp Oficial
              </label>
              <input
                id="cfg-tel"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.telefone_whatsapp}
                onChange={(e) => setInst((p) => ({ ...p, telefone_whatsapp: e.target.value }))}
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="cfg-horario" className="form-label">
                Horário Oficial de Atendimento
              </label>
              <input
                id="cfg-horario"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.horario_atendimento_brt}
                onChange={(e) =>
                  setInst((p) => ({ ...p, horario_atendimento_brt: e.target.value }))
                }
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="cfg-hero-tag" className="form-label">
                Selo Superior Padrão do Hero (.hero-tag)
              </label>
              <input
                id="cfg-hero-tag"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.hero_tag_padrao}
                onChange={(e) => setInst((p) => ({ ...p, hero_tag_padrao: e.target.value }))}
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="cfg-hero-tit" className="form-label">
                Título Institucional Padrão do Hero *
              </label>
              <input
                id="cfg-hero-tit"
                type="text"
                required
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.hero_titulo_padrao}
                onChange={(e) => setInst((p) => ({ ...p, hero_titulo_padrao: e.target.value }))}
              />
            </div>

            <div className="form-field col-12">
              <label htmlFor="cfg-hero-desc" className="form-label">
                Descrição Institucional Padrão do Hero
              </label>
              <textarea
                id="cfg-hero-desc"
                rows={3}
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.hero_descricao_padrao}
                onChange={(e) => setInst((p) => ({ ...p, hero_descricao_padrao: e.target.value }))}
              />
            </div>

            <div className="form-field col-12">
              <div className="form-label" style={{ marginBottom: "0.35rem" }}>
                Compromissos Padrão da Lateral Direita do Hero (exibidos quando ainda não há
                notícias publicadas no mural)
              </div>
              <div style={{ display: "grid", gap: "0.65rem" }}>
                {inst.compromissos_padrao.map((comp, idx) => (
                  <div
                    key={idx}
                    style={{
                      border: "1px solid var(--border-subtle)",
                      backgroundColor: "var(--bg)",
                      borderRadius: "8px",
                      padding: "0.75rem",
                    }}
                  >
                    <div className="form-grid-12">
                      <div className="form-field col-4">
                        <label htmlFor={`cfg-comp-tit-${idx}`} className="form-label">
                          Título do Compromisso {idx + 1}
                        </label>
                        <input
                          id={`cfg-comp-tit-${idx}`}
                          type="text"
                          disabled={!canEdit || isBusy}
                          className="form-input"
                          value={comp.titulo}
                          onChange={(e) => {
                            const next = inst.compromissos_padrao.map((item, i) =>
                              i === idx ? { ...item, titulo: e.target.value } : item
                            );
                            setInst((p) => ({ ...p, compromissos_padrao: next }));
                          }}
                        />
                      </div>

                      <div className="form-field col-8">
                        <label htmlFor={`cfg-comp-desc-${idx}`} className="form-label">
                          Descrição do Compromisso {idx + 1}
                        </label>
                        <input
                          id={`cfg-comp-desc-${idx}`}
                          type="text"
                          disabled={!canEdit || isBusy}
                          className="form-input"
                          value={comp.descricao}
                          onChange={(e) => {
                            const next = inst.compromissos_padrao.map((item, i) =>
                              i === idx ? { ...item, descricao: e.target.value } : item
                            );
                            setInst((p) => ({ ...p, compromissos_padrao: next }));
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="form-field col-6">
              <label htmlFor="cfg-seo-tit" className="form-label">
                Título SEO no Google
              </label>
              <input
                id="cfg-seo-tit"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.seo_titulo}
                onChange={(e) => setInst((p) => ({ ...p, seo_titulo: e.target.value }))}
              />
            </div>

            <div className="form-field col-6">
              <label htmlFor="cfg-seo-desc" className="form-label">
                Descrição SEO / Compartilhamento Social
              </label>
              <input
                id="cfg-seo-desc"
                type="text"
                disabled={!canEdit || isBusy}
                className="form-input"
                value={inst.seo_descricao}
                onChange={(e) => setInst((p) => ({ ...p, seo_descricao: e.target.value }))}
              />
            </div>
          </div>

          {canEdit ? (
            <div className="form-actions-bar">
              <AsyncActionButton
                type="submit"
                className="btn-solid-brand"
                anyBusy={isBusy}
                loading={isActionBusy("mkt-salvar-config")}
                loadingLabel="Salvando dados oficiais..."
              >
                Salvar Informações Oficiais da Empresa
              </AsyncActionButton>
            </div>
          ) : null}
        </form>
      ) : null}

      {/* ABA 3: Inteligência de Tráfego First-Party & Ferramentas de Mercado (LGPD) */}
      {activeTab === "TRAFEGO_FERRAMENTAS" ? (
        <div style={{ display: "grid", gap: "1.1rem" }}>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>
              Funil de Tráfego First-Party (Últimos {trafego.janela_dias} Dias — Sem PII / LGPD)
            </h2>
            <p className="form-hint" style={{ marginTop: 0 }}>
              Métricas próprias contabilizadas diretamente pelo servidor da S2 Projetos (imunes a
              bloqueadores de anúncios e 100% anônimas).
            </p>

            <div className="kpi-grid" style={{ marginBottom: "1.1rem" }}>
              <div className="kpi-card">
                <span className="kpi-value">{trafego.visitas_vitrine}</span>
                <span className="kpi-label">Visitas na Home</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-value">{trafego.cliques_hero}</span>
                <span className="kpi-label">Cliques no Hero</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-value">{trafego.leituras_noticias}</span>
                <span className="kpi-label">Leituras de Notícias</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-value">{trafego.leituras_editais}</span>
                <span className="kpi-label">Leituras de Editais</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-value">{trafego.solicitacoes_b2g}</span>
                <span className="kpi-label">Contatos B2G Órgãos</span>
              </div>
              <div className="kpi-card">
                <span className="kpi-value">
                  {trafego.dispositivos.mobile} / {trafego.dispositivos.desktop}
                </span>
                <span className="kpi-label">Celular / Computador</span>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
                gap: "1rem",
              }}
            >
              <div>
                <h3 style={{ marginTop: 0, fontSize: "1rem" }}>Principais Origens (utm_source)</h3>
                {trafego.canais_origem.length === 0 ? (
                  <p className="form-hint">Nenhum evento de tráfego contabilizado no período.</p>
                ) : (
                  <ResponsiveTable ariaLabel="Origens de tráfego por canal">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">Origem / Mídia</th>
                          <th scope="col">Interações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trafego.canais_origem.map((c, idx) => (
                          <tr key={idx}>
                            <td>
                              <strong>{c.utm_source}</strong> ({c.utm_medium})
                            </td>
                            <td>{c.eventos}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ResponsiveTable>
                )}
              </div>

              <div>
                <h3 style={{ marginTop: 0, fontSize: "1rem" }}>
                  Campanhas Rastreadas (utm_campaign)
                </h3>
                {trafego.campanhas_utm.length === 0 ? (
                  <p className="form-hint">Nenhuma campanha UTM registrada ainda.</p>
                ) : (
                  <ResponsiveTable ariaLabel="Desempenho por campanha UTM">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th scope="col">Campanha</th>
                          <th scope="col">Interações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trafego.campanhas_utm.map((cp, idx) => (
                          <tr key={idx}>
                            <td>
                              <code>{cp.utm_campaign}</code> ({cp.utm_source})
                            </td>
                            <td>{cp.eventos}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ResponsiveTable>
                )}
              </div>
            </div>
          </div>

          <form className="card" onSubmit={handleSalvarConfiguracaoGeral}>
            <h2 style={{ marginTop: 0 }}>
              Ferramentas de Gestão de Tráfego do Mercado (Google Consent Mode v2 &amp; LGPD)
            </h2>
            <p className="form-hint" style={{ marginTop: 0 }}>
              Informe os códigos das ferramentas externas utilizadas pela equipe de marketing. Por
              segurança arquitetural (Regra 01 LGPD), estas tags atuam{" "}
              <strong>exclusivamente nas páginas públicas</strong> e são bloqueadas na Área do
              Candidato e na Gestão Interna.
            </p>

            <div className="form-grid-12">
              <div className="form-field col-4">
                <label htmlFor="tag-gtm" className="form-label">
                  Google Tag Manager (GTM-...)
                </label>
                <ClearableInput
                  id="tag-gtm"
                  type="text"
                  placeholder="Ex.: GTM-ABC1234"
                  value={ferramentas.gtm_container_id}
                  disabled={!canEdit || isBusy}
                  onValueChange={(v) => setFerramentas((p) => ({ ...p, gtm_container_id: v }))}
                  onClear={() => setFerramentas((p) => ({ ...p, gtm_container_id: "" }))}
                />
              </div>

              <div className="form-field col-4">
                <label htmlFor="tag-ga4" className="form-label">
                  Google Analytics 4 (G-...)
                </label>
                <ClearableInput
                  id="tag-ga4"
                  type="text"
                  placeholder="Ex.: G-1A2B3C4D5E"
                  value={ferramentas.ga4_measurement_id}
                  disabled={!canEdit || isBusy}
                  onValueChange={(v) => setFerramentas((p) => ({ ...p, ga4_measurement_id: v }))}
                  onClear={() => setFerramentas((p) => ({ ...p, ga4_measurement_id: "" }))}
                />
              </div>

              <div className="form-field col-4">
                <label htmlFor="tag-gads" className="form-label">
                  Google Ads (AW-...)
                </label>
                <ClearableInput
                  id="tag-gads"
                  type="text"
                  placeholder="Ex.: AW-987654321"
                  value={ferramentas.google_ads_id}
                  disabled={!canEdit || isBusy}
                  onValueChange={(v) => setFerramentas((p) => ({ ...p, google_ads_id: v }))}
                  onClear={() => setFerramentas((p) => ({ ...p, google_ads_id: "" }))}
                />
              </div>

              <div className="form-field col-4">
                <label htmlFor="tag-pixel" className="form-label">
                  Meta Pixel ID (Instagram / Facebook)
                </label>
                <ClearableInput
                  id="tag-pixel"
                  type="text"
                  placeholder="Ex.: 123456789012345"
                  value={ferramentas.meta_pixel_id}
                  disabled={!canEdit || isBusy}
                  onValueChange={(v) => setFerramentas((p) => ({ ...p, meta_pixel_id: v }))}
                  onClear={() => setFerramentas((p) => ({ ...p, meta_pixel_id: "" }))}
                />
              </div>

              <div className="form-field col-4">
                <label htmlFor="tag-li" className="form-label">
                  LinkedIn Insight Partner ID (B2G)
                </label>
                <ClearableInput
                  id="tag-li"
                  type="text"
                  placeholder="Ex.: 5432109"
                  value={ferramentas.linkedin_partner_id}
                  disabled={!canEdit || isBusy}
                  onValueChange={(v) => setFerramentas((p) => ({ ...p, linkedin_partner_id: v }))}
                  onClear={() => setFerramentas((p) => ({ ...p, linkedin_partner_id: "" }))}
                />
              </div>

              <div className="form-field col-4">
                <label htmlFor="tag-clarity" className="form-label">
                  Microsoft Clarity Project ID (UX Público)
                </label>
                <ClearableInput
                  id="tag-clarity"
                  type="text"
                  placeholder="Ex.: k9x8z7w6v5"
                  value={ferramentas.clarity_project_id}
                  disabled={!canEdit || isBusy}
                  onValueChange={(v) => setFerramentas((p) => ({ ...p, clarity_project_id: v }))}
                  onClear={() => setFerramentas((p) => ({ ...p, clarity_project_id: "" }))}
                />
              </div>

              <div className="form-field col-12">
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={ferramentas.banner_consentimento_ativo}
                    disabled={!canEdit || isBusy}
                    onChange={(e) =>
                      setFerramentas((p) => ({
                        ...p,
                        banner_consentimento_ativo: e.target.checked,
                      }))
                    }
                  />
                  <span>
                    Exibir barra de consentimento LGPD (Google Consent Mode v2) nas páginas
                    públicas quando houver tags externas configuradas
                  </span>
                </label>
              </div>
            </div>

            {canEdit ? (
              <div className="form-actions-bar">
                <AsyncActionButton
                  type="submit"
                  className="btn-solid-brand"
                  anyBusy={isBusy}
                  loading={isActionBusy("mkt-salvar-config")}
                  loadingLabel="Salvando tags..."
                >
                  Salvar Integrações de Tráfego
                </AsyncActionButton>
              </div>
            ) : null}
          </form>
        </div>
      ) : null}

      {/* ABA 4: Solicitações Institucionais de Órgãos Públicos (B2G) */}
      {activeTab === "LEADS_B2G" ? (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>
            Solicitações de Proposta Técnica — Órgãos Públicos ({leadsB2g.length})
          </h2>
          <p className="form-hint" style={{ marginTop: 0 }}>
            Contatos enviados por Prefeituras, Câmaras Municipais, Autarquias e Conselhos através da
            página inicial.
          </p>

          {leadsB2g.length === 0 ? (
            <p className="form-hint">Nenhuma solicitação institucional registrada até o momento.</p>
          ) : (
            <ResponsiveTable ariaLabel="Solicitações institucionais de órgãos públicos">
              <table className="data-table data-table-stacked">
                <caption>Fila de atendimento institucional B2G</caption>
                <thead>
                  <tr>
                    <th scope="col">Protocolo / Data</th>
                    <th scope="col">Órgão &amp; Município</th>
                    <th scope="col">Responsável &amp; Contatos</th>
                    <th scope="col">Demanda / Origem</th>
                    <th scope="col">Status &amp; Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {leadsB2g.map((ld) => (
                    <tr key={ld.id}>
                      <td data-label="Protocolo / Data">
                        <code>{ld.protocolo}</code>
                        <div className="form-hint">{ld.data_hora_brt} BRT</div>
                      </td>

                      <td data-label="Órgão & Município">
                        <strong>{ld.orgao_nome}</strong>
                        <div className="form-hint">{ld.municipio_uf}</div>
                      </td>

                      <td data-label="Responsável & Contatos">
                        <div>
                          <strong>{ld.nome_contato}</strong>
                          {ld.cargo_contato ? ` (${ld.cargo_contato})` : ""}
                        </div>
                        <div className="form-hint">
                          {ld.email_institucional} • {ld.telefone}
                        </div>
                      </td>

                      <td data-label="Demanda / Origem">
                        <div style={{ fontSize: "0.86rem" }}>{ld.escopo_demanda}</div>
                        <div className="form-hint">
                          UTM: <code>{ld.utm_source}</code> / <code>{ld.utm_campaign}</code>
                        </div>
                      </td>

                      <td data-label="Status & Ações">
                        <div style={{ marginBottom: "0.35rem" }}>
                          <span className="badge-status">{ld.status_label}</span>
                        </div>
                        {canEdit ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                            {ld.status === "NOVA" ? (
                              <AsyncActionButton
                                type="button"
                                className="btn-solid-brand"
                                style={{ fontSize: "0.75rem", padding: "0.24rem 0.55rem" }}
                                anyBusy={isBusy}
                                loading={isActionBusy(`b2g-st-${ld.id}-EM_ATENDIMENTO`)}
                                loadingLabel="Atendendo..."
                                onClick={() => {
                                  void handleAtualizarStatusB2g(ld.id, "EM_ATENDIMENTO");
                                }}
                              >
                                Iniciar Atendimento
                              </AsyncActionButton>
                            ) : null}

                            {ld.status !== "PROPOSTA_ENVIADA" && ld.status !== "CONVERTIDA" ? (
                              <AsyncActionButton
                                type="button"
                                className="btn-outline-brand"
                                style={{ fontSize: "0.75rem", padding: "0.24rem 0.55rem" }}
                                anyBusy={isBusy}
                                loading={isActionBusy(`b2g-st-${ld.id}-PROPOSTA_ENVIADA`)}
                                loadingLabel="Salvando..."
                                onClick={() => {
                                  void handleAtualizarStatusB2g(ld.id, "PROPOSTA_ENVIADA");
                                }}
                              >
                                Proposta Enviada
                              </AsyncActionButton>
                            ) : null}

                            <button
                              type="button"
                              className="btn-danger-outline"
                              style={{ fontSize: "0.75rem", padding: "0.24rem 0.55rem" }}
                              onClick={() =>
                                setConfirmTarget({ kind: "ARQUIVAR_B2G", lead: ld })
                              }
                            >
                              Arquivar
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </div>
      ) : null}
    </div>
  );
}
