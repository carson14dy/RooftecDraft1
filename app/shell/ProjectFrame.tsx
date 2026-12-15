// The project frame (A6; plan 2.3): the part shared by the nine project pages, drawn above each page's own content:
// the breadcrumb, the job's title and sub line, the page's two context buttons and the More menu, the accountability
// strip (who is accountable, the next action, its due date), the eight job tabs and the 12-step track. Ported from the
// pinned shell template: the markup is the generated FRAME:PROJECT block, unchanged
// (app/ui/generated/_shell/ProjectFrame.tsx), and the page under it is the generated board's PageBody. The frame's
// behaviour that needs no data is here: the track's words, the due chip, the tab bar's current tab and dots, and the
// More menu through the frame's popup manager (K11). What the frame shows for a job (its steps' facts, the next action,
// who is accountable) stays on the design's logic in the sample test build until A28 ports the project frame's logic.
//
// Wired as the office frame was in A4: the sample test build draws each project design page inside it
// (app/sample/office.tsx). A28: the Overview (app/pages/project/overview/) draws it on a real job: `frameValues` below builds the
// frame's `kitFr…` values from the job's own data, and `RetireDialog` is the K6 reason dialog the More menu's "Retire job…" opens.
import { createElement, Fragment, type ReactNode, useEffect, useRef, useState } from "react";

import { t, tp } from "../pages/project/overview/words";
import { reloadLatest } from "../kit/StaleEdit";
import { trapTab, syncModal } from "../kit/Sheet";
import { ProjectFrame as Block } from "../ui/generated/_shell/ProjectFrame";
import { SampleLabel } from "../kit/SampleLabel";
import { SAMPLE_NO_SEND } from "../lib/sample-send";
import { type Bag, typedText } from "../ui/runtime";

/** One step of the 12-step track: its id, name and colour (the design's STEPS). */
export interface Step {
  id: string;
  name: string;
  color: string;
}

/** The step a job leaves the track by; it is never "Done" and never "Next". */
export const EXIT_STEP = "lost-dead";

/**
 * A step's word on the track for a job now at `now`: "Here now", "Done" (before it), "Next" (the one after it),
 * "Later", and "Exit" for Lost & Dead. A job in Lost & Dead has no Done or Next. `cls` is the step's class.
 */
export function trackWord(steps: readonly Step[], i: number, now: string): { word: string; cls: string; cur: boolean; done: boolean } {
  const s = steps[i]!;
  const at = steps.findIndex((x) => x.id === now);
  const exit = s.id === EXIT_STEP;
  const lost = now === EXIT_STEP;
  const done = !lost && i < at && !exit;
  const cur = s.id === now;
  const word = cur ? "Here now" : done ? "Done" : exit ? "Exit" : !lost && i === at + 1 ? "Next" : "Later";
  return { word, cls: "kit-trk-s" + (cur ? " is-cur" : done ? " is-done" : exit ? " is-exit" : ""), cur, done };
}

/**
 * The next action's due chip: "Due <when>" and its class; overdue ("now", or a date marked overdue) is drawn red; a next
 * action without a due date reads "unknown", never a date or zero (invariant 6).
 */
export function dueChip(due: string | null | undefined): { text: string; cls: string } {
  const d = String(due ?? "");
  const overdue = /^now$/i.test(d) || /overdue/i.test(d);
  return { text: d ? "Due " + d : "unknown", cls: "kit-due" + (overdue ? " is-ov" : d ? "" : " is-unk") };
}

/** Who is accountable, as the strip shows it: a person, or "Not assigned" with "?" when nobody is. */
export function accountable(p: { name: string; init: string } | null | undefined): { who: string; init: string } {
  return p ? { who: p.name, init: p.init } : { who: "Not assigned", init: "?" };
}

/** The tab bar: the current tab is marked `aria-current="page"`; a tab with something waiting on the person has a dot. */
export function frameTab(t: { id: string; label: string; href: string }, current: string | null, dots: readonly string[]) {
  const dot = dots.includes(t.id);
  return { label: t.label, href: t.href, cur: t.id === current ? "page" : null, dot, aria: t.label + (dot ? ", something here waits on you" : "") };
}

/** The page's context buttons: at most two; the first is the primary; a button that is off does nothing and says why. */
export function frameActions(acts: readonly { label: string; href?: string; go?: () => void; popup?: string; off?: boolean; why?: string }[]) {
  return acts.slice(0, 2).map((a, i) => ({
    label: a.label,
    href: a.href || "",
    isLink: !!a.href,
    isBtn: !a.href,
    popup: a.popup || "false",
    pri: i === 0 ? "sv-btn sv-pri sv-f" : "sv-btn sv-f",
    off: !!a.off,
    why: a.off ? a.why || "" : "",
    go: a.off ? () => {} : a.go || (() => {}),
  }));
}

/** The frame above a project page's own content (`children`), from the bag (`kitFrOn`, `kitFr…`). */
export function ProjectFrame({ bag, children }: { bag: Bag; children?: ReactNode }): ReactNode {
  return (
    <>
      {Block(bag)}
      {children}
    </>
  );
}

// ---------- A28: the frame on a real job ----------

/** The eight job tabs, in the design's order: key and name. */
export const JOB_TABS = [
  ["overview", "Overview"],
  ["measure", "Measure"],
  ["quote", "Quote"],
  ["agreement", "Agreement"],
  ["payments", "Payments"],
  ["materials", "Materials"],
  ["production", "Production"],
  ["closeout", "Closeout"],
] as const;
export type JobTab = (typeof JOB_TABS)[number][0];

/** Each tab's address today: the Overview is the new page; the others are the old screens until their tasks (plan 4.1, "Links during the build"). */
export function projectTabHref(tab: string, id: string): string {
  const seg = encodeURIComponent(id);
  switch (tab) {
    case "measure": return `/projects/${seg}/measure`;
    case "quote": return `/projects/${seg}/quote`;
    case "agreement": return `/projects/${seg}/agreement`;
    case "payments": return `/projects/${seg}/payments`;
    case "materials": return `/projects/${seg}/materials`;
    case "production": return `/projects/${seg}/production`;
    case "closeout": return `/projects/${seg}/closeout`;
    default: return `/projects/${seg}`;
  }
}

/** The tab each step of the track opens (the design's kitFrStepTab). */
export const STEP_TAB: Readonly<Record<string, JobTab>> = {
  "opportunity-leads": "overview", leads: "overview", inspection: "measure", quote: "quote", proposal: "quote", agreement: "agreement",
  materials: "materials", install: "production", closeout: "closeout", paid: "payments", "follow-up": "closeout", "lost-dead": "overview",
};

/** The 12 steps, in order, with the design's colours (the track's `--c`). The ids and names are the server's (packages/domain, steps.ts). */
export const TRACK: readonly Step[] = [
  { id: "opportunity-leads", name: "Opportunity Leads", color: "#2E6BFF" },
  { id: "leads", name: "Leads", color: "#7A1FC2" },
  { id: "inspection", name: "Inspection", color: "#FF6800" },
  { id: "quote", name: "Quote", color: "#FFBA0A" },
  { id: "proposal", name: "Proposal", color: "#00A0A8" },
  { id: "agreement", name: "Agreement", color: "#10236C" },
  { id: "materials", name: "Materials", color: "#6B4A27" },
  { id: "install", name: "Install", color: "#B3381C" },
  { id: "closeout", name: "Closeout", color: "#977909" },
  { id: "paid", name: "Paid", color: "#0FA14A" },
  { id: "follow-up", name: "Follow Up", color: "#FF6FB5" },
  { id: "lost-dead", name: "Lost & Dead", color: "#7C7C82" },
];

const PLAIN_AVATAR = "background:#ECEEF2;color:#3B4A5A";

/** Up to two initials of a name, as the shell makes them. */
export const initialsOf = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

const titleCase = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1).replaceAll("_", " ") : s);

/** A stored day (YYYY-MM-DD) as "Dec 12, 2026", with no time-zone shift. A value that is not a day is shown as it is. */
export function dayText(d: string): string {
  const [y, m, x] = d.split("-").map(Number);
  return y && m && x ? new Date(Date.UTC(y, m - 1, x)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : d;
}

/** Today's day (YYYY-MM-DD) in a zone: the one clock read of the frame, taken only after mount. */
export function todayIn(now: Date, zone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export interface FrameInput {
  /** Sample 2: the SAMPLE label rides on the frame. */
  sample?: boolean;
  jobId: string;
  jobNumber: string;
  address: string | null;
  /** The sub line's facts, already worded; empty ones are left out. */
  sub: string[];
  /** The step now (the server's id), and its name. */
  step: { id: string; label: string };
  accountable: string | null;
  next: string | null;
  /** The next action's due day (YYYY-MM-DD) or null: unknown. */
  due: string | null;
  /** The clock, null until the page has mounted (so the server and the first client render match). */
  today: string | null;
  /**
   * Whether the viewer may open a tab's page. A tab that is not open is left out of the tab bar, and no button or step on the frame leads to it.
   * The seam stays, but the Overview page passes an always-true answer: the pinned design draws all eight tabs for every role (open question
   * for Carson, see app/pages/project/overview/bag.ts), and a page a role cannot open shows its own refusal when the person lands.
   */
  mayOpen: (tab: JobTab) => boolean;
  moreOpen: boolean;
  moreToggle: () => void;
  moreItems: Array<{ label: string; pick: () => void }>;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
}

/** The frame's `kitFr…` values for a real job. The Overview is the current tab; the other tabs lead to their old screens. */
export function frameValues(i: FrameInput): Bag {
  const exit = i.step.id === EXIT_STEP;
  const track = TRACK.map((x, n) => {
    const w = trackWord(TRACK, n, i.step.id);
    const fact = w.cur && exit ? t("retired") : x.id === EXIT_STEP && !w.cur ? t("only if lost") : "";
    const tab = STEP_TAB[x.id] ?? "overview";
    // A step whose tab the viewer cannot open is drawn as plain text, with no link.
    const open = i.mayOpen(tab);
    return {
      name: x.name, sid: x.id, word: w.word, fact, href: open ? projectTabHref(tab, i.jobId) : "", link: open, text: !open,
      cls: w.cls, cur: w.cur ? "step" : null, done: w.done, color: x.color,
      aria: x.name + ": " + w.word + (fact ? ", " + fact : "") + (open ? ". Open its tab" : ""),
    };
  });
  const due = i.due ? dayText(i.due) : "";
  const overdue = !!i.due && !!i.today && i.due < i.today;
  const who = accountable(i.accountable ? { name: i.accountable, init: initialsOf(i.accountable) } : null);
  const nextTab = STEP_TAB[i.step.id] ?? "overview";
  const OPEN: Record<string, string> = { measure: t("Open Measure"), quote: t("Open Quote"), agreement: t("Open Agreement"), payments: t("Open Payments"), materials: t("Open Materials"), production: t("Open Production"), closeout: t("Open Closeout") };
  const acts = nextTab === "overview" || !i.mayOpen(nextTab) ? [] : frameActions([{ label: OPEN[nextTab] ?? "", href: projectTabHref(nextTab, i.jobId) }]);
  return {
    kitFrOn: true, kitFrEmpty: false, kitFrFull: true, kitFrModeText: "", kitFrFirst: { title: "", text: "" },
    kitFrCrumb: t("Pipeline"), kitFrCrumbJob: i.address ? createElement(Fragment, null, i.jobNumber + " ", typedText(i.address)) : i.jobNumber + " " + t("no address yet"), kitFrCrumbHref: projectTabHref("overview", i.jobId), kitFrCrumbTab: t("Overview"),
    kitFrTitle: i.address ? typedText(i.address) : t("Property without an address"), kitFrSub: i.sample === true ? createElement(Fragment, null, createElement(SampleLabel), " ", createElement("span", { "data-testid": "sample-no-send" }, SAMPLE_NO_SEND), " ", i.sub.filter(Boolean).join(" · ")) : i.sub.filter(Boolean).join(" · "),
    kitFrActs: acts, kitFrHasActs: acts.length > 0,
    kitFrTabsList: JOB_TABS.filter(([k]) => i.mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: projectTabHref(k, i.jobId) }, "overview", [])),
    kitFrTrack: track, kitFrStepName: i.step.label,
    kitFrMore: i.moreItems.map((m) => ({ label: m.label, popup: "dialog", pick: m.pick })), kitFrHasMore: i.moreItems.length > 0,
    kitFrMoreX: i.moreOpen ? "true" : "false", kitFrMoreOpen: i.moreToggle, kitOn: { FRMORE: i.moreOpen }, kitJobId: i.jobNumber, shMenuKey: i.menuKey,
    kitFrWho: i.accountable ? typedText(who.who) : who.who, kitFrWhoInit: who.init, kitFrWhoAv: PLAIN_AVATAR,
    kitFrNextText: i.next?.trim() ? typedText(i.next) : t("No next action yet"),
    kitFrDue: due ? "Due " + due : t("unknown"),
    kitFrDueCls: "kit-due" + (overdue ? " is-ov" : due ? "" : " is-unk"),
    // Done, Change and Reassign open the next-action sheet (P-26), which no live page has yet: the strip draws none of them.
    kitFrCanStrip: false, kitFrCanReassign: false, kitFrDone: () => {}, kitFrChange: () => {}, kitFrReassign: () => {},
  };
}

/** The sub line's fact for the work type and the lead source, worded as the old page worded them. */
export const wordOf = (s: string | null | undefined): string => (s ? titleCase(s) : "");

// ---------- K6: Retire job ----------

/** The retirement reasons the route takes (packages/domain, RETIREMENT_REASONS: key to the word shown). */
export type ReasonList = ReadonlyArray<readonly [key: string, label: string]>;

export type RetireResult =
  | { kind: "ok" }
  | { kind: "stale"; changedBy: string | null; changedAt: string | null }
  | { kind: "refused"; message: string };

/**
 * The reason dialog for Retire job… (K6 and K4). Nothing happens until a reason is chosen. `retire` sends the reason with the revision the dialog
 * holds and answers ok, stale (409 stale_revision, naming who changed the job and when) or refused (any other answer, with the server's own message,
 * as the 409 agreement_executed). Reload latest asks `latest` for the job's revision as it is now and clears the choice; Keep my text takes the new
 * revision and keeps the choice, so the next Retire is the person's own. Open items 84 and 85: after Reload latest focus goes to the sheet's first
 * field (the first reason), and a Retire with no reason chosen says so and focuses the first reason.
 */
export function RetireDialog(p: {
  jobNumber: string;
  reasons: ReasonList;
  revision: number;
  timeZone?: string;
  retire: (reason: string, revision: number) => Promise<RetireResult>;
  latest: () => Promise<number | null>;
  onClose: () => void;
  onDone: () => void;
}): ReactNode {
  const [reason, setReason] = useState("");
  const [rev, setRev] = useState(p.revision);
  const [err, setErr] = useState("");
  const [stale, setStale] = useState<{ changedBy: string | null; changedAt: string | null } | null>(null);
  const [refused, setRefused] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const first = () => box.current?.querySelector<HTMLElement>("[data-kit-reason]")?.focus();
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("h2")?.focus();
    syncModal(false);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        p.onClose();
      } else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      syncModal(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const when = (iso: string | null) => {
    if (!iso) return "";
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone: p.timeZone || "America/Chicago", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).toLowerCase();
    } catch {
      return "";
    }
  };
  const confirm = async () => {
    if (busy) return;
    if (!reason) {
      setErr(t("Choose a reason."));
      setTimeout(first, 0);
      return;
    }
    setBusy(true);
    setRefused("");
    const r = await p.retire(reason, rev);
    setBusy(false);
    if (r.kind === "ok") p.onDone();
    else if (r.kind === "stale") setStale({ changedBy: r.changedBy, changedAt: r.changedAt });
    else setRefused(r.message);
  };
  const takeLatest = async (keepChoice: boolean) => {
    const n = await p.latest();
    if (n !== null) setRev(n);
    if (keepChoice) {
      setStale(null);
      return;
    }
    const r = reloadLatest({ reason: "" });
    setReason(r.fields.reason);
    setErr("");
    setStale(null);
    setTimeout(first, 0);
  };
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={p.onClose} />
      <div ref={box} id="kit-k-K6" className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby="kit-sheet-k-h" data-sh-pop="K6" style={{ width: "420px" }}>
        <div className="sh-dlgh">
          <h2 id="kit-sheet-k-h" tabIndex={-1}>{tp("Retire the job {1}", p.jobNumber)}</h2>
          <button type="button" className="sh-x sv-f" aria-label={t("Close retire job")} onClick={p.onClose}>
            <svg width="14" height="14" aria-hidden="true"><use href="#kitg-x" /></svg>
          </button>
        </div>
        {stale ? (
          <div className="kit-alert" role="alert">
            <p>
              {t("This changed since you opened it.")}{" "}
              {stale.changedBy ? (when(stale.changedAt) ? tp("{1} edited it at {2}.", stale.changedBy, when(stale.changedAt)) : `${stale.changedBy} edited it.`) : ""}
            </p>
            <div className="kit-row">
              <button type="button" id="kit-stale-reload" className="kit-act sv-f" onClick={() => void takeLatest(false)}>{t("Reload latest")}</button>
              <button type="button" className="kit-act sv-f" onClick={() => void takeLatest(true)}>{t("Keep my text")}</button>
            </div>
          </div>
        ) : null}
        {refused ? <p className="kit-refuse" role="alert">{refused}</p> : null}
        <p className="kit-p kit-muted">{t("The job leaves the open list. It stays in the records.")}</p>
        <fieldset className="kit-fs">
          <legend>{t("Reason")}</legend>
          <div className="kit-opts">
            {p.reasons.map(([k, label]) => (
              <button key={k} type="button" data-kit-reason={k} className="kit-opt sv-f" aria-pressed={reason === k ? "true" : "false"} onClick={() => { setReason(k); setErr(""); }}>
                <span className="kit-ind" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          {err ? <p className="sv-err" role="alert">{err}</p> : null}
        </fieldset>
        <div className="sh-acts">
          <button type="button" className="sv-btn sv-f" onClick={p.onClose}>{t("Cancel")}</button>
          <button type="button" className="sv-btn sv-pri sv-f" disabled={busy} onClick={() => void confirm()}>{t("Retire")}</button>
        </div>
      </div>
    </div>
  );
}
