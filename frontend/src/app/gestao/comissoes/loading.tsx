import PageLoadingState from "@/components/PageLoadingState";

export default function GestaoComissoesLoading() {
  return (
    <PageLoadingState
      eyebrow="Operação dos Certames • Bancas de Cotas & Perícia PcD"
      title="Carregando fila de heteroidentificação e perícia médica..."
      description="Consultando requerimentos reservados e controle auditado de acesso ao cofre privado LGPD."
      cardsCount={2}
    />
  );
}
