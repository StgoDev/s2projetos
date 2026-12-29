import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoMarketingLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão Interna • Marketing & Institucional"
      title="Carregando console de Marketing, Notícias e Tráfego..."
      description="Consultando destaques do Hero, informações oficiais da empresa, funil UTM e solicitações de órgãos públicos."
      cardsCount={3}
    />
  );
}
