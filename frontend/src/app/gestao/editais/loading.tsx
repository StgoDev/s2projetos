import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoEditaisLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão de Editais • Controle Normativo"
      title="Carregando editais cadastrados e fila de homologação..."
      description="Consultando versões vigentes, visibilidade pública e assinaturas SHA-256 no servidor."
      cardsCount={2}
    />
  );
}
