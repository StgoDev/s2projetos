import PageLoadingState from "@/components/PageLoadingState";

export default function EditaisLoading() {
  return (
    <PageLoadingState
      eyebrow="Editais e Concursos"
      title="Consultando editais e publicações oficiais..."
      description="Carregando a relação atualizada de concursos públicos e processos seletivos."
      cardsCount={2}
    />
  );
}
