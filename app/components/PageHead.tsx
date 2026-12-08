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
  /** The label is typed by a person (an address): the walk leaves it as typed. */
  typed?: boolean;
}

export function PageHead({ crumbs, title, titleTyped, sub, actions }: { crumbs?: Crumb[]; title: ReactNode; /** The title is typed by a person (an address): the walk leaves it as typed. */ titleTyped?: boolean; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      {crumbs && crumbs.length > 0 ? (
        <nav className="breadcrumb" aria-label="Breadcrumb">
          <ol>
            {crumbs.map((c, i) => (
              <li key={`${c.label}-${i}`}>
                {c.to && i < crumbs.length - 1 ? <Link to={c.to} data-sh-nw={c.typed ? "" : undefined}>{c.label}</Link> : <span aria-current={i === crumbs.length - 1 ? "page" : undefined} data-sh-nw={c.typed ? "" : undefined}>{c.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div className="page-title">
        <div className="page-title-text">
          <h1 data-sh-nw={titleTyped ? "" : undefined}>{title}</h1>
          {sub ? <p className="page-sub">{sub}</p> : null}
        </div>
        {actions ? <div className="actions">{actions}</div> : null}
      </div>
    </div>
  );
}
