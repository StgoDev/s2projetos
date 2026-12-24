import type { ReactNode } from "react";

interface ResponsiveTableProps {
  ariaLabel: string;
  children: ReactNode;
}

/**
 * Contêiner semântico e acessível (WCAG 2.1 AA) para tabelas de dados:
 * - Em telas médias/grandes: isola eventual overflow horizontal dentro do próprio card sem empurrar o layout.
 * - Em telas móveis (<= 768px): atua em conjunto com `.data-table-stacked` e `td[data-label]` para exibir cartões empilhados sem rolagem lateral.
 */
export default function ResponsiveTable({ ariaLabel, children }: ResponsiveTableProps) {
  return (
    <div className="table-responsive" role="region" aria-label={ariaLabel} tabIndex={0}>
      {children}
    </div>
  );
}
