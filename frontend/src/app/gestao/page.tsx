import type { Metadata } from "next";
import Link from "next/link";
import { InitialSuspendedNotice } from "@/components/SuspendedNotice";
import { hasAnyStaffRole, requireStaffSession } from "@/lib/gestao-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Painel Executivo — Gestão Interna",
  robots: { index: false, follow: false },
};

export default async function GestaoInternaPage({
  searchParams,
}: {
  searchParams: Promise<{ acesso_restrito?: string }>;
}) {
  const params = await searchParams;
  const { session } = await requireStaffSession();
  const { operador, metricas } = session;

  return (
    <section aria-labelledby="titulo-gestao-interna">
      <div className="section-header" style={{ marginBottom: "1.25rem" }}>
        <span className="section-eyebrow">Painel Administrativo Next.js + API Python Headless</span>
        <h1 id="titulo-gestao-interna" className="section-title">
          Central de Governança e Operação de Certames
        </h1>
        <p className="section-lead">
          100% dos atos operacionais abaixo são processados pelas APIs transacionais auditadas do
          backend Python com Segregação de Funções (SoD) e trilha <code>HMAC-SHA256</code>.
        </p>
      </div>

      {params.acesso_restrito ? (
        <InitialSuspendedNotice
          severity="ERROR"
          title="Acesso bloqueado por Segregação de Funções (RBAC)"
          message={`Seu perfil atual (${operador.roles.join(", ")}) não possui permissão para acessar o módulo solicitado.`}
          guidance="Utilize apenas os módulos habilitados no seu painel ou solicite a atuação do operador responsável pela respectiva alçada."
          clearUrlParamsOnDismiss={["acesso_restrito"]}
        />
      ) : null}

      <div className="kpi-grid" aria-label="Indicadores em tempo real">
        <div className="kpi-card">
          <span className="kpi-value">{metricas.total_certames}</span>
          <span className="kpi-label">Certames Ativos</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{metricas.total_inscricoes}</span>
          <span className="kpi-label">Inscrições Registradas</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{metricas.isencoes_pendentes}</span>
          <span className="kpi-label">Isenções Pendentes</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{metricas.recursos_pendentes}</span>
          <span className="kpi-label">Recursos em Aberto</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{metricas.snapshots_gerados}</span>
          <span className="kpi-label">Snapshots Imutáveis</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-value">{metricas.eventos_auditoria}</span>
          <span className="kpi-label">Eventos na Trilha HMAC</span>
        </div>
      </div>

      <div className="portal-grid">
        {hasAnyStaffRole(operador.roles, [
          "GESTOR_EDITAL",
          "HOMOLOGADOR",
          "AUDITOR_CONTROLE_INTERNO",
        ]) ? (
          <article className="portal-card">
            <div>
              <h3>Editais Cadastrados &amp; Homologação</h3>
              <p>
                Consulte todos os certames administrados pelo sistema, confira o PDF oficial,
                homologue publicações e gerencie a abertura das janelas de inscrição.
              </p>
            </div>
            <Link href="/gestao/editais" className="btn-solid-brand">
              Ver Editais Cadastrados
            </Link>
          </article>
        ) : null}

        {hasAnyStaffRole(operador.roles, [
          "GESTOR_EDITAL",
          "FINANCEIRO",
          "HOMOLOGADOR",
          "AUDITOR_CONTROLE_INTERNO",
        ]) ? (
          <article className="portal-card">
            <div>
              <h3>Inscrições, Isenções e Arrecadação</h3>
              <p>
                Julgue pedidos de isenção e atendimento PcD, emita lotes de CCI via Celery e
                acompanhe a conciliação PIX/Boleto/GRU.
              </p>
            </div>
            <Link href="/gestao/inscricoes" className="btn-solid-brand">
              Abrir Operação de Inscritos e Financeiro
            </Link>
          </article>
        ) : null}

        {hasAnyStaffRole(operador.roles, ["AVALIADOR", "HOMOLOGADOR"]) ? (
          <article className="portal-card">
            <div>
              <h3>Correção às Cegas Desidentificada</h3>
              <p>
                Lançamento de notas discursivas e títulos por <code>codigo_anonimo</code> e abertura
                homologada de envelopes.
              </p>
            </div>
            <Link href="/gestao/correcao-cega" className="btn-solid-brand">
              Abrir Correção às Cegas
            </Link>
          </article>
        ) : null}

        {hasAnyStaffRole(operador.roles, [
          "COMISSAO_COTAS",
          "PERICIA_PCD",
          "AUDITOR_CONTROLE_INTERNO",
        ]) ? (
          <article className="portal-card">
            <div>
              <h3>Bancas de Heteroidentificação e Perícia PcD</h3>
              <p>
                Visualização temporária auditada (<code>&lt;= 120s</code>) de laudos e mídias de{" "}
                <code>s2-docs-private</code> em tela dividida com parecer fundamentado.
              </p>
            </div>
            <Link href="/gestao/comissoes" className="btn-solid-brand">
              Abrir Split-View das Comissões
            </Link>
          </article>
        ) : null}

        {hasAnyStaffRole(operador.roles, [
          "AVALIADOR",
          "GESTOR_EDITAL",
          "HOMOLOGADOR",
          "AUDITOR_CONTROLE_INTERNO",
        ]) ? (
          <article className="portal-card">
            <div>
              <h3>Recursos, Gabarito Oficial e Snapshots</h3>
              <p>
                Relatoria desidentificada de recursos, publicação de gabaritos (com anulação
                universal) e geração de listas com <code>snapshot_sha256</code>.
              </p>
            </div>
            <Link href="/gestao/recursos" className="btn-solid-brand">
              Gerenciar Recursos e Classificação
            </Link>
          </article>
        ) : null}

        {hasAnyStaffRole(operador.roles, [
          "RH_ORGAO",
          "HOMOLOGADOR",
          "AUDITOR_CONTROLE_INTERNO",
        ]) ? (
          <article className="portal-card">
            <div>
              <h3>Convocação RH &amp; Verificador de Auditoria</h3>
              <p>
                Lotes de chamada com alternância AC/Cotas, exportação privada ao RH e verificação
                matemática da cadeia criptográfica <code>AuditLogEntry</code>.
              </p>
            </div>
            <Link href="/gestao/convocacao" className="btn-solid-brand">
              Abrir Convocações e Trilha HMAC
            </Link>
          </article>
        ) : null}

        {hasAnyStaffRole(operador.roles, [
          "MARKETING_COMUNICACAO",
          "GESTOR_EDITAL",
          "HOMOLOGADOR",
          "AUDITOR_CONTROLE_INTERNO",
        ]) ? (
          <article className="portal-card">
            <div>
              <h3>Marketing, Notícias do Hero &amp; Tráfego</h3>
              <p>
                Gerencie os destaques e notícias do palco principal da Home, dados oficiais da
                empresa, links UTM, funil de tráfego LGPD e solicitações B2G de órgãos públicos.
              </p>
            </div>
            <Link href="/gestao/marketing" className="btn-solid-brand">
              Abrir Painel de Marketing e Vitrine
            </Link>
          </article>
        ) : null}
      </div>
    </section>
  );
}
