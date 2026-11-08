import type { ReactNode } from "react";
import { Link } from "react-router";

/**
 * The page head under the shell's header (design-system.md section 4): a breadcrumb in accent-ink links with "/"
 * separators and the current page in charcoal, the h1 (32 px / 800, 24 px on a phone), an optional muted subline
 * joined by middle dots, and the page's main action on the right.
 */
export interface Crumb {
  label: string;
  to?: string;
}

export function PageHead({ crumbs, title, sub, actions }: { crumbs?: Crumb[]; title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      {crumbs && crumbs.length > 0 ? (
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <ol>
            {crumbs.map((c, i) => (
              <li key={`${c.label}-${i}`}>
                {c.to && i < crumbs.length - 1 ? <Link to={c.to}>{c.label}</Link> : <span aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div className="page-title">
        <div className="page-title-text">
          <h1>{title}</h1>
          {sub ? <p className="page-sub">{sub}</p> : null}
        </div>
        {actions ? <div className="actions">{actions}</div> : null}
      </div>
    </div>
  );
}
