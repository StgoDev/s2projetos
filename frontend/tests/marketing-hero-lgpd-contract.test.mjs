import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, "../src");

test("Módulo de Marketing controla o .hero-banner com fallback institucional, portal /noticias e isolamento LGPD", () => {
  const homeSrc = fs.readFileSync(path.join(srcRoot, "app/page.tsx"), "utf8");
  const heroSrc = fs.readFileSync(
    path.join(srcRoot, "components/marketing/HeroEditorialStage.tsx"),
    "utf8"
  );
  const orchSrc = fs.readFileSync(
    path.join(srcRoot, "components/marketing/PublicMarketingOrchestrator.tsx"),
    "utf8"
  );
  const adminSrc = fs.readFileSync(
    path.join(srcRoot, "app/gestao/marketing/GestaoMarketingClient.tsx"),
    "utf8"
  );

  // 1. Home delega o .hero-banner ao HeroEditorialStage dedicado exclusivamente às Notícias
  assert.match(homeSrc, /HeroEditorialStage/);
  assert.match(homeSrc, /B2gInstitutionalSection/);
  assert.match(heroSrc, /className="hero-banner"/);
  assert.match(heroSrc, /Notícias &amp; Comunicados/);
  assert.match(heroSrc, /Compromissos em Cada Seleção/);
  assert.doesNotMatch(heroSrc, /Entrar na Área do Candidato/);
  assert.doesNotMatch(heroSrc, /Ver Editais e Concursos/);

  // 2. Isolamento LGPD estrito: bloqueio de tags externas em /candidato e /gestao + Consent Mode v2
  assert.match(orchSrc, /pathname\.startsWith\("\/candidato"\)/);
  assert.match(orchSrc, /pathname\.startsWith\("\/gestao"\)/);
  assert.match(orchSrc, /return null;/);
  assert.match(orchSrc, /'ad_storage'/);
  assert.match(orchSrc, /'analytics_storage'/);
  assert.doesNotMatch(orchSrc, /localStorage/);

  // 3. Streaming loading.tsx presente nas novas rotas /noticias e /gestao/marketing (Regra 06)
  assert.ok(fs.existsSync(path.join(srcRoot, "app/noticias/loading.tsx")));
  assert.ok(fs.existsSync(path.join(srcRoot, "app/noticias/[slug]/loading.tsx")));
  assert.ok(fs.existsSync(path.join(srcRoot, "app/gestao/marketing/loading.tsx")));
  assert.ok(fs.existsSync(path.join(srcRoot, "app/sitemap.ts")));

  // 4. Console /gestao/marketing cumpre Regras 05, 06 e 07
  assert.match(adminSrc, /useAsyncAction/);
  assert.match(adminSrc, /SuspendedNotice/);
  assert.match(adminSrc, /ClearableInput/);
  assert.match(adminSrc, /role="alertdialog"/);
  assert.match(adminSrc, /Tornar indisponível/);
  assert.doesNotMatch(adminSrc, /<form[^>]*\b(action|method)=/i);
});

test("Preview Dinâmico em Tempo Real (0ms) de Notícias e Campanhas do Hero funciona em memória sem sujar o banco", () => {
  const simPath = path.join(srcRoot, "domain/marketing/MarketingDraftSimulator.ts");
  const modalPath = path.join(
    srcRoot,
    "components/marketing/MarketingDraftPreviewModal.tsx"
  );
  const heroPath = path.join(srcRoot, "components/marketing/HeroEditorialStage.tsx");
  const adminPath = path.join(srcRoot, "app/gestao/marketing/GestaoMarketingClient.tsx");

  assert.ok(fs.existsSync(simPath), "MarketingDraftSimulator.ts deve existir");
  assert.ok(fs.existsSync(modalPath), "MarketingDraftPreviewModal.tsx deve existir");

  const simSrc = fs.readFileSync(simPath, "utf8");
  const modalSrc = fs.readFileSync(modalPath, "utf8");
  const heroSrc = fs.readFileSync(heroPath, "utf8");
  const adminSrc = fs.readFileSync(adminPath, "utf8");

  // 1. Simulador OOP puro (sem fetch/mutação de banco) que mescla o rascunho na vitrine simulada
  assert.match(simSrc, /export class MarketingDraftSimulator/);
  assert.match(simSrc, /static simulate\(/);
  assert.doesNotMatch(simSrc, /\bfetch\s*\(/);

  // 2. HeroEditorialStage intercepta links durante o preview do rascunho para evitar fuga da tela
  assert.match(heroSrc, /disableNavigationInDraftPreview/);
  assert.match(heroSrc, /focusedSlugOverride/);
  assert.match(heroSrc, /onDraftPreviewLinkClick/);

  // 3. Modal acessível renderiza tanto o .hero-banner quanto o artigo /noticias com alternador Desktop/Celular
  assert.match(modalSrc, /createPortal/);
  assert.match(modalSrc, /role="dialog"/);
  assert.match(modalSrc, /aria-modal="true"/);
  assert.match(modalSrc, /1\. Palco Principal na Home \(\.hero-banner\)/);
  assert.match(modalSrc, /2\. Página Completa da Notícia \(\/noticias\)/);
  assert.match(modalSrc, /Computador \(100%\)/);
  assert.match(modalSrc, /Celular \(390px\)/);
  assert.match(modalSrc, /Salvar Publicação Agora/);

  // 4. Formulário dedicado sob demanda disponibiliza o botão Pré-visualizar e o Preview ao Vivo
  const editorPath = path.join(
    srcRoot,
    "components/marketing/MarketingPublicationEditor.tsx"
  );
  assert.ok(fs.existsSync(editorPath), "MarketingPublicationEditor.tsx deve existir");
  const editorSrc = fs.readFileSync(editorPath, "utf8");

  assert.match(editorSrc, /MarketingDraftSimulator\.simulate/);
  assert.match(editorSrc, /MarketingDraftPreviewModal/);
  assert.match(editorSrc, /Pré-visualizar/);
  assert.match(editorSrc, /Preview ao Vivo abaixo do formulário/);
  assert.match(adminSrc, /MarketingPublicationEditor/);
  assert.match(adminSrc, /editorState\.open/);
});

test("Imagem opcional de compartilhamento social (OpenGraph/UTM) e Editor dedicado sob demanda cumprem Regras 01, 05, 06 e 07", () => {
  const layoutSrc = fs.readFileSync(path.join(srcRoot, "app/layout.tsx"), "utf8");
  const noticiaSlugSrc = fs.readFileSync(
    path.join(srcRoot, "app/noticias/[slug]/page.tsx"),
    "utf8"
  );
  const uploadSvcSrc = fs.readFileSync(
    path.join(srcRoot, "domain/marketing/MarketingImageUploadService.ts"),
    "utf8"
  );
  const utmModalSrc = fs.readFileSync(
    path.join(srcRoot, "components/marketing/MarketingUtmShareModal.tsx"),
    "utf8"
  );
  const editorSrc = fs.readFileSync(
    path.join(srcRoot, "components/marketing/MarketingPublicationEditor.tsx"),
    "utf8"
  );
  const adminSrc = fs.readFileSync(
    path.join(srcRoot, "app/gestao/marketing/GestaoMarketingClient.tsx"),
    "utf8"
  );

  // 1. Rotas BFF de upload e streaming público/staff presentes
  assert.ok(
    fs.existsSync(path.join(srcRoot, "app/api/gestao/marketing/upload-imagem/route.ts"))
  );
  assert.ok(
    fs.existsSync(path.join(srcRoot, "app/api/gestao/marketing/midia/[sha256]/route.ts"))
  );
  assert.ok(
    fs.existsSync(path.join(srcRoot, "app/api/marketing/midia/[sha256]/route.ts"))
  );

  // 2. Metadados SSR OpenGraph e Twitter Card com metadataBase absoluto e imagem opcional
  assert.match(layoutSrc, /metadataBase:\s*resolveMetadataBase\(\)/);
  assert.match(noticiaSlugSrc, /summary_large_image/);
  assert.match(noticiaSlugSrc, /possui_imagem_social/);
  assert.match(noticiaSlugSrc, /width:\s*1200/);
  assert.match(noticiaSlugSrc, /height:\s*630/);

  // 3. Upload OOP assíncrono com XMLHttpRequest.upload.onprogress e pré-validação magic bytes
  assert.match(uploadSvcSrc, /export class MarketingImageUploadService/);
  assert.match(uploadSvcSrc, /xhr\.upload\.onprogress/);
  assert.match(uploadSvcSrc, /validateClientMagicBytes/);

  // 4. Modal de Links Rastreados (UTM) integra o Card de Prévia Social e atalho para imagem opcional
  assert.match(utmModalSrc, /Links Rastreados \(UTM\) para Campanha:/);
  assert.match(utmModalSrc, /MarketingSocialSharePreviewCard/);
  assert.match(utmModalSrc, /Adicionar Imagem Opcional a esta Campanha/);

  // 5. Editor é uma visão dedicada sob demanda (fechada por padrão), com imagem opcional recolhida e confirmação alertdialog ao remover
  assert.match(adminSrc, /open:\s*false/);
  assert.match(editorSrc, /← Voltar para a Lista de Publicações/);
  assert.match(editorSrc, /\+ Adicionar Imagem de Compartilhamento \(Opcional\)/);
  assert.match(editorSrc, /role="progressbar"/);
  assert.match(editorSrc, /role="alertdialog"/);
  assert.match(editorSrc, /Remover Imagem de Compartilhamento Social\?/);

  // 6. No Hero a miniatura fica somente no card lateral .hero-pillars; em /noticias fica ao lado do card e em /noticias/[slug] ilustra o artigo
  const heroSrc = fs.readFileSync(
    path.join(srcRoot, "components/marketing/HeroEditorialStage.tsx"),
    "utf8"
  );
  const noticiasListSrc = fs.readFileSync(
    path.join(srcRoot, "app/noticias/page.tsx"),
    "utf8"
  );
  assert.match(heroSrc, /pillar-item-with-thumb/);
  assert.match(heroSrc, /pillar-thumb-img/);
  assert.match(noticiasListSrc, /noticia-card-with-thumb/);
  assert.match(noticiasListSrc, /noticia-card-thumb-img/);
  assert.match(noticiaSlugSrc, /displayImageUrl/);
  assert.match(noticiaSlugSrc, /<figure\b/i);
});

test("Central de Preferências de Privacidade e Cookies (LGPD), Web Vitals e Painel de Performance operam sem localStorage e com isolamento estrito", () => {
  const policyPath = path.join(srcRoot, "domain/marketing/LgpdConsentPolicy.ts");
  const collectorPath = path.join(
    srcRoot,
    "domain/marketing/WebPerformanceCollector.ts"
  );
  const centerPath = path.join(
    srcRoot,
    "components/marketing/LgpdConsentCenter.tsx"
  );
  const perfPanelPath = path.join(
    srcRoot,
    "components/marketing/MarketingAnalyticsPerformancePanel.tsx"
  );
  const orchPath = path.join(
    srcRoot,
    "components/marketing/PublicMarketingOrchestrator.tsx"
  );

  assert.ok(fs.existsSync(policyPath));
  assert.ok(fs.existsSync(collectorPath));
  assert.ok(fs.existsSync(centerPath));
  assert.ok(fs.existsSync(perfPanelPath));
  assert.ok(
    fs.existsSync(path.join(srcRoot, "app/api/marketing/consentimento/route.ts"))
  );
  assert.ok(
    fs.existsSync(path.join(srcRoot, "app/api/marketing/performance/route.ts"))
  );

  const policySrc = fs.readFileSync(policyPath, "utf8");
  const collectorSrc = fs.readFileSync(collectorPath, "utf8");
  const centerSrc = fs.readFileSync(centerPath, "utf8");
  const perfPanelSrc = fs.readFileSync(perfPanelPath, "utf8");
  const orchSrc = fs.readFileSync(orchPath, "utf8");

  // 1. Governança granular LGPD com cookie First-Party (zero localStorage)
  assert.match(policySrc, /export class LgpdConsentPolicy/);
  assert.match(policySrc, /performance_stats/);
  assert.match(policySrc, /marketing_public/);
  assert.doesNotMatch(policySrc, /localStorage/);

  // 2. Aviso inicial funciona sem depender de GTM externo e Central LGPD abre em todas as rotas
  assert.match(centerSrc, /Preferências de Privacidade e Cookies \(LGPD\)/);
  assert.match(centerSrc, /Apenas Essenciais/);
  assert.match(centerSrc, /Personalizar/);
  assert.match(centerSrc, /Salvar Minhas Preferências/);
  assert.match(orchSrc, /<LgpdConsentCenter/);
  assert.match(orchSrc, /<PublicMarketingScriptsGate/);

  // 3. Coletor Web Vitals (TTFB/LCP) restrito às rotas públicas e integrado ao painel de gestão com 6 sub-abas analíticas (incluindo Geolocalização & Polos)
  const geoBffPath = path.join(srcRoot, "lib/marketing-geo-bff.ts");
  assert.ok(fs.existsSync(geoBffPath), "marketing-geo-bff.ts deve existir");
  const geoBffSrc = fs.readFileSync(geoBffPath, "utf8");

  assert.match(geoBffSrc, /export class MarketingGeoBffAdapter/);
  assert.match(geoBffSrc, /X-S2-Geo-Allowed/);
  assert.match(policySrc, /GEO_CONTEXT_COOKIE_NAME = "s2_geo_ctx"/);
  assert.match(policySrc, /expireFirstPartyCookie\(GEO_CONTEXT_COOKIE_NAME\)/);

  assert.match(collectorSrc, /largest-contentful-paint/);
  assert.match(collectorSrc, /ttfb_ms/);
  assert.match(perfPanelSrc, /analytics-subtabs-grid/);
  assert.match(perfPanelSrc, /1\. Diagnóstico & Adesão LGPD/);
  assert.match(perfPanelSrc, /2\. Velocidade & Web Vitals/);
  assert.match(perfPanelSrc, /3\. Perfil & Horários de Pico/);
  assert.match(perfPanelSrc, /4\. Geolocalização & Polos/);
  assert.match(perfPanelSrc, /5\. Funil & Campanhas UTM/);
  assert.match(perfPanelSrc, /6\. Configurar LGPD & Tags/);
  assert.match(perfPanelSrc, /k-Anonimato/);
  assert.match(perfPanelSrc, /role="tabpanel"/);
  assert.match(perfPanelSrc, /Performance Real do Sistema no Navegador dos Usuários/);
  assert.match(perfPanelSrc, /Diagnóstico Automático &amp; Ações para Aumentar a Performance/);
  assert.match(perfPanelSrc, /Escolhas dos Usuários nas Preferências de Privacidade e Cookies/);
});
