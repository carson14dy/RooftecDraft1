import { useEffect, useRef } from "react";
import { Link } from "react-router";

import { type Me } from "./Shell";
import { canReadPayments } from "./payments/PaymentsEntry";

export type ProjectTab = "overview" | "measurements" | "quote" | "agreement" | "payments";

/**
 * The project tab bar (design-system.md section 5, templates 17 and 24): plain links to the screens that exist.
 * Payments appears only for the role that may read it. No Planned or empty tabs. The current tab carries
 * aria-current="page", a sand fill and an ink underline; on a phone the row scrolls inside itself, never the page.
 */
/** The hooks the e2e specs use to find the Agreement and Payments links (they live on the tab bar, F30). */
const HOOKS: Partial<Record<ProjectTab, string>> = { agreement: "agreement-link", payments: "payments-link" };

export function ProjectTabs({ projectId, current, me }: { projectId: string; current: ProjectTab; me: Pick<Me, "role"> }) {
  const base = `/projects/${projectId}`;
  // The Overview hub is Owner/Admin only (F6): an Estimator would land on a screen the API refuses.
  const tabs: { key: ProjectTab; label: string; to: string }[] = [
    ...(me.role === "owner_admin" ? [{ key: "overview" as const, label: "Overview", to: base }] : []),
    { key: "measurements", label: "Measurements", to: `${base}/measurements` },
    { key: "quote", label: "Quote", to: `${base}/quote` },
    { key: "agreement", label: "Agreement", to: `${base}/agreement` },
  ];
  if (canReadPayments(me)) tabs.push({ key: "payments", label: "Payments", to: `${base}/payments` });
  // On a phone the row scrolls inside itself: bring the current tab into view (the row only, never the page).
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = row.current;
    const tab = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !tab) return;
    if (tab.offsetLeft + tab.offsetWidth > nav.scrollLeft + nav.clientWidth || tab.offsetLeft < nav.scrollLeft) nav.scrollLeft = tab.offsetLeft - 16;
  }, [current]);
  return (
    <nav className="project-tabs" aria-label="Project sections" ref={row} style={{ scrollPaddingInline: 16 }}>
      {tabs.map((t) => (
        <Link key={t.key} to={t.to} className={t.key === current ? "project-tab current" : "project-tab"} aria-current={t.key === current ? "page" : undefined}
          data-testid={HOOKS[t.key]}
          onFocus={(e) => e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" })}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
