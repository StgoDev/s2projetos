import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import FooterPrivacyButton from "@/components/marketing/FooterPrivacyButton";
import PublicMarketingOrchestrator from "@/components/marketing/PublicMarketingOrchestrator";
import NavigationFeedbackBar from "@/components/NavigationFeedbackBar";
import { GlobalSuspendedNoticeHost } from "@/components/SuspendedNotice";
import {
  DEFAULT_MARKETING_VITRINE,
  type MarketingVitrineResponse,
} from "@/domain/marketing/MarketingTypes";
import "./globals.css";

async function fetchLayoutMarketingConfig(): Promise<MarketingVitrineResponse> {
  const baseUrl = process.env.INTERNAL_API_BASE_URL || "http://backend:8000/api/v1";
  try {
    const res = await fetch(`${baseUrl}/marketing/vitrine`, {
      cache: "no-store",
    });
    if (!res.ok) return DEFAULT_MARKETING_VITRINE;
    return (await res.json()) as MarketingVitrineResponse;
  } catch {
    return DEFAULT_MARKETING_VITRINE;
  }
}

function resolveMetadataBase(): URL {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "https://s2projetos.com.br").trim();
  try {
    return new URL(raw);
  } catch {
    return new URL("https://s2projetos.com.br");
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "S2 Projetos — Gestão de Concursos Públicos e Processos Seletivos",
    template: "%s | S2 Projetos (s2projetos.com.br)",
  },
  description:
    "S2 Projetos (s2projetos.com.br): planejamento, organização e execução completa de Concursos Públicos e Processos Seletivos, com segurança jurídica, transparência e conformidade com a LGPD.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const vitrine = await fetchLayoutMarketingConfig();
  const inst = vitrine.institucional;

  return (
    <html lang="pt-BR">
      <body>
        <NavigationFeedbackBar />
        <GlobalSuspendedNoticeHost />
        <PublicMarketingOrchestrator ferramentas={vitrine.ferramentas_trafego} />

        {/* Atalhos obrigatórios e-MAG 3.1 / WCAG 2.4.1 (Bypass Blocks) */}
        <a href="#conteudo-principal" className="skip-link">
          Ir para o conteúdo principal
        </a>
        <a href="#acessos-rapidos" className="skip-link">
          Ir para os links de acesso rápido
        </a>
        <a href="#rodape-institucional" className="skip-link">
          Ir para o rodapé institucional
        </a>

        {/* Barra superior de acessibilidade e governança */}
        <div className="emag-bar" role="region" aria-label="Atalhos de acessibilidade e-MAG">
          <div className="emag-bar-inner">
            <ul className="emag-shortcuts">
              <li>
                <a href="#conteudo-principal">Conteúdo [1]</a>
              </li>
              <li>
                <a href="#acessos-rapidos">Acessos Rápidos [2]</a>
              </li>
              <li>
                <Link href="/editais">Editais [3]</Link>
              </li>
              <li>
                <a href="#rodape-institucional">Rodapé [4]</a>
              </li>
            </ul>
            <span>
              Transparência Pública • Segurança Jurídica • Proteção de Dados (LGPD) • Acessibilidade
              Digital
            </span>
          </div>
        </div>

        <header role="banner" className="site-header">
          <nav aria-label="Navegação principal do portal" className="site-nav">
            <Link href="/" className="brand-link">
              <span className="brand-mark" aria-hidden="true">
                S2
              </span>
              <span className="brand-text">
                <span className="brand-title">{inst.nome_fantasia || "S2 Projetos"}</span>
                <span className="brand-subtitle">Concursos Públicos &amp; Processos Seletivos</span>
              </span>
            </Link>

            <ul className="nav-links">
              <li>
                <Link href="/#sobre" className="nav-link-item">
                  A Empresa
                </Link>
              </li>
              <li>
                <Link href="/noticias" className="nav-link-item">
                  Notícias
                </Link>
              </li>
              <li>
                <Link href="/editais" className="nav-link-item">
                  Editais e Concursos
                </Link>
              </li>
              <li>
                <Link href="/candidato" className="nav-cta">
                  Área do Candidato
                </Link>
              </li>
            </ul>
          </nav>
        </header>

        <main id="conteudo-principal" tabIndex={-1} className="container">
          {children}
        </main>

        <footer id="rodape-institucional" role="contentinfo" className="site-footer">
          <div className="footer-grid">
            <div className="footer-col">
              <h2>{inst.nome_fantasia || "S2 Projetos"} (s2projetos.com.br)</h2>
              <p>
                A {inst.nome_fantasia || "S2 Projetos"} atua no planejamento, organização e execução
                completa de Concursos Públicos e Processos Seletivos, entregando segurança jurídica
                aos órgãos públicos e transparência aos candidatos.
              </p>
              <div style={{ fontSize: "0.84rem", color: "#cbd5e1", marginTop: "0.5rem" }}>
                {inst.razao_social ? <div>{inst.razao_social}</div> : null}
                {inst.cnpj ? <div>CNPJ: {inst.cnpj}</div> : null}
                {inst.cidade_uf ? <div>Sede: {inst.cidade_uf}</div> : null}
                {inst.email_suporte_candidato ? (
                  <div>Atendimento ao Candidato: {inst.email_suporte_candidato}</div>
                ) : null}
                {inst.horario_atendimento_brt ? <div>{inst.horario_atendimento_brt}</div> : null}
              </div>
            </div>

            <div className="footer-col">
              <h2>Serviços ao Candidato</h2>
              <ul className="footer-links">
                <li>
                  <Link href="/editais">Concursos e Editais Abertos</Link>
                </li>
                <li>
                  <Link href="/noticias">Notícias e Comunicados Oficiais</Link>
                </li>
                <li>
                  <Link href="/candidato">Inscrições, Isenção e 2ª Via PIX/Boleto</Link>
                </li>
                <li>
                  <Link href="/candidato">Recursos, Resultados e Convocações</Link>
                </li>
              </ul>
            </div>

            <div className="footer-col">
              <h2>Administração &amp; Privacidade</h2>
              <ul className="footer-links">
                <li>
                  <Link href="/gestao">Gestão Interna</Link>
                </li>
                <li>
                  <FooterPrivacyButton />
                </li>
              </ul>
            </div>
          </div>

          <div className="footer-bottom">
            <span>
              © {new Date().getFullYear()} {inst.nome_fantasia || "S2 Projetos"} — Todos os direitos
              reservados.
            </span>
            <span>
              Documentos oficiais com autenticidade verificável • Proteção integral de dados
              pessoais (LGPD)
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
