import PageLoadingState from "@/components/PageLoadingState";

export default function NoticiasLoading() {
  return (
    <PageLoadingState
      eyebrow="Notícias e Comunicados Oficiais"
      title="Carregando notícias e comunicados..."
      description="Consultando as últimas publicações oficiais e atualizações dos certames."
      cardsCount={3}
    />
  );
}
