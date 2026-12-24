import PageLoadingState from "@/components/PageLoadingState";

export default function RootLoading() {
  return (
    <PageLoadingState
      eyebrow="S2 Projetos • Carregamento Instantâneo"
      title="Carregando informações do portal..."
      description="Aguarde um instante enquanto consultamos os dados atualizados no servidor."
      cardsCount={2}
    />
  );
}
