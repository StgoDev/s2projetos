import PageLoadingState from "@/components/PageLoadingState";

export default function NoticiaDetalheLoading() {
  return (
    <PageLoadingState
      eyebrow="Comunicado Oficial"
      title="Abrindo publicação oficial..."
      description="Carregando o texto integral e os vínculos oficiais do comunicado."
      cardsCount={1}
    />
  );
}
