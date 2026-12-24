import PageLoadingState from "@/components/PageLoadingState";

export default function EditalDetailLoading() {
  return (
    <PageLoadingState
      eyebrow="Publicação Oficial"
      title="Carregando edital, quadro de cargos e cronograma..."
      description="Obtendo a edição vigente, vagas, remunerações e datas oficiais diretamente do servidor."
      cardsCount={2}
    />
  );
}
