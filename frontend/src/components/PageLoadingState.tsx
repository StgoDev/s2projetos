import InlineSpinner from "./InlineSpinner";
import SuspenseActivityBeacon from "./SuspenseActivityBeacon";

interface PageLoadingStateProps {
  eyebrow: string;
  title: string;
  description: string;
  cardsCount?: number;
}

/**
 * Componente padronizado de Streaming Skeleton (Regra 06 — WCAG 2.1 AA).
 * Exibido instantaneamente pelo React Suspense (`loading.tsx`) enquanto os Server Components
 * consultam a API Python / PostgreSQL.
 */
export default function PageLoadingState({
  eyebrow,
  title,
  description,
  cardsCount = 2,
}: PageLoadingStateProps) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <SuspenseActivityBeacon label={title} />
      <div className="card page-loading-box">
        <span className="section-eyebrow">{eyebrow}</span>
        <div className="page-loading-header">
          <InlineSpinner size={22} />
          <h1 style={{ margin: 0, fontSize: "1.35rem" }}>{title}</h1>
        </div>
        <p className="form-hint" style={{ margin: "0.25rem 0 0.75rem", fontSize: "0.95rem" }}>
          {description}
        </p>
        <div className="skeleton-line" style={{ width: "88%" }} aria-hidden="true" />
        <div className="skeleton-line" style={{ width: "64%" }} aria-hidden="true" />
      </div>

      {Array.from({ length: cardsCount }).map((_, idx) => (
        <div key={idx} className="card" aria-hidden="true">
          <div className="skeleton-line" style={{ width: "42%", height: "18px", marginTop: 0 }} />
          <div className="skeleton-line" style={{ width: "94%" }} />
          <div className="skeleton-line" style={{ width: "78%" }} />
          <div className="skeleton-line" style={{ width: "55%" }} />
        </div>
      ))}
    </div>
  );
}
