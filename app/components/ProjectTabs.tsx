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
export function ProjectTabs({ projectId, current, me }: { projectId: string; current: ProjectTab; me: Pick<Me, "role"> }) {
  const base = `/projects/${projectId}`;
  const tabs: { key: ProjectTab; label: string; to: string }[] = [
    { key: "overview", label: "Overview", to: base },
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
    <nav className="project-tabs" aria-label="Project sections" ref={row}>
      {tabs.map((t) => (
        <Link key={t.key} to={t.to} className={t.key === current ? "project-tab current" : "project-tab"} aria-current={t.key === current ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
