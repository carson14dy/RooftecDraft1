import type { ReactNode } from "react";

import { Icon, type IconName } from "./Icon";

/**
 * The state panels from template 26 (design-system.md section 5, "State panels"): one card with a 48 px icon tile and
 * a title, a large muted icon (or skeleton rows while loading), one message line and at most two actions. The words
 * say what is true: "queued on this device" never says sent, and nothing here stands in for a value with zero.
 */
export type StateKind = "first-use" | "loading" | "unavailable" | "offline" | "permission";

/** The five kinds, in the design system's order (the kit's panel states reuse them: app/kit/PanelState.ts). */
export const STATE_KINDS: readonly StateKind[] = ["first-use", "loading", "unavailable", "offline", "permission"];

/** How a panel tells assistive technology what it is: a loading panel is a busy live status; the others are plain. */
export function stateLive(kind: StateKind): { role?: "status"; busy?: true } {
  return kind === "loading" ? { role: "status", busy: true } : {};
}

const DEFAULTS: Record<StateKind, { icon: IconName; title: string; message: string }> = {
  "first-use": { icon: "folder", title: "First project", message: "No projects yet" },
  loading: { icon: "loader", title: "Loading", message: "Loading your records..." },
  unavailable: { icon: "map", title: "Source unavailable", message: "This source is unavailable right now." },
  offline: { icon: "image", title: "Offline", message: "Saved on this device until you are back online." },
  permission: { icon: "lock", title: "Permission needed", message: "This view is for owners" },
};

export function StatePanel({
  kind,
  title,
  message,
  icon,
  actions,
  headingLevel = 2,
  children,
}: {
  kind: StateKind;
  title?: string;
  message?: ReactNode;
  icon?: IconName;
  /** At most two: the first is the primary action. */
  actions?: ReactNode;
  headingLevel?: 1 | 2 | 3;
  children?: ReactNode;
}) {
  const d = DEFAULTS[kind];
  const H = `h${headingLevel}` as "h1" | "h2" | "h3";
  const loading = kind === "loading";
  const live = stateLive(kind);
  return (
    <section className={`state-panel state-${kind}`} aria-busy={live.busy} role={live.role} data-state={kind}>
      <header className="state-head">
        <span className="icon-tile">
          <Icon name={icon ?? d.icon} />
        </span>
        <H>{title ?? d.title}</H>
      </header>
      <div className="state-body">
        {loading ? (
          <>
            <p className="state-message">{message ?? d.message}</p>
            <div className="skeleton" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div className="skeleton-row" key={i}>
                  <span className="skeleton-box" />
                  <span className="skeleton-lines">
                    <i />
                    <i />
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <span className="state-art">
              <Icon name={icon ?? d.icon} size={64} />
            </span>
            <p className="state-message">{message ?? d.message}</p>
          </>
        )}
        {children}
        {actions ? <div className="state-actions">{actions}</div> : null}
      </div>
    </section>
  );
}
