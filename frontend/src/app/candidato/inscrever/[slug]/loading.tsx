import PageLoadingState from "@/components/PageLoadingState";

export default function InscricaoLoading() {
  return (
    <PageLoadingState
      eyebrow="Inscrição Online"
      title="Preparando formulário oficial de inscrição..."
      description="Validando janela aberta no cronograma e carregando cargos e modalidades de concorrência."
      cardsCount={1}
    />
  );
}
