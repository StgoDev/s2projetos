import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoLoading() {
  return (
    <PageLoadingState
      eyebrow="Gestão Interna • Sincronização Segura"
      title="Carregando módulo administrativo..."
      description="Validando permissões do operador e consultando registros auditados no servidor."
      cardsCount={2}
    />
  );
}
