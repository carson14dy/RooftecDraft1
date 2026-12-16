// The Production page's signed form (PG-85), apply (PG-86) and impact tiles (A36b, PR 4). Pure, on the page's bag (./bag.ts and ./co-bag.ts call it): no I/O, no clock, no design logic and no
// sample data. The meaning of each key follows the design's logic (app/ui/legacy/Project-Production.logic.ts), read and not imported.
//   * Upload the signed form and Apply are the Owner's and the Admins' (estimate.accept) and are drawn only on an approved or issued change order that is not superseded. The General contractor,
//     Sales and the Project manager are offered neither, and read no amount here.
//   * Apply is on (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"; this is the dated decision D113.10 waited for). It
//     calls the accept route. A rule the server warns about (no signed form on file, the job is closed) comes back as a warning, the sheet lists it, and its button then reads "Acknowledge and apply":
//     one more press sends the request again with the acknowledgement. The design's "Practice copy" line is no longer a permanent reason; with no signed form the card and the sheet say so, and
//     nothing stops the Owner (docs/spec/acknowledge.md).
//   * The tiles read the newest applied (accepted) change order: the Owner's change-order read names its number; for the others the request read says only that one was applied. Materials, Dates and
//     Invoices have no record on this page, so they say "Check ... against change order vN"; Crew and Readiness read the work-order and readiness reads. No design sample text is in this file.
//   * An amount is shown only to the Owner and Admins, only as the server sent it: text in, text out.
import { dayText } from "../../../shell/ProjectFrame";
import { sizeText } from "../materials/actions";
import type { Bag } from "../../../ui/runtime";
import { HOWS, HOW_WORD, NO_SIGNED_FORM } from "./co-apply-save";
import type { ChangeOrderRow, ChangeOrdersBody, ImpactItemView } from "./co-data";
import type { PageData } from "./data";
import type { Actions, UiState } from "./ui";
import { t, tp } from "./words";

const live = (v: ChangeOrderRow): boolean => v.state === "approved" || v.state === "issued";

/** The card's fields for the signed form and the apply, on one change order (what ./co-bag.ts spreads over its quiet ones). */
export function applyCard(a: { owner: boolean; online: boolean; superseded: boolean; ver: ChangeOrderRow | null; why: string; act: Actions; dayOf: (iso: string) => string }) {
  const { ver, act } = a;
  const files = ver?.returnFiles ?? [];
  const last = files[files.length - 1];
  const open = a.owner && !!ver && !a.superseded && live(ver);
  const blocks = [!last ? NO_SIGNED_FORM() : "", open && !a.online ? t("Applying needs a connection.") : ""].filter(Boolean);
  return {
    signed: a.owner && last ? tp("Signed form recorded {1} · {2}", a.dayOf(last.createdAt), HOW_WORD(last.method)) : "", hasSigned: a.owner && !!last,
    canUpload: open, upOff: !a.online, upload: () => ver && act.open("up", { entId: ver.versionId, f: {} }), upWhy: open && !a.online ? t("Uploading needs a connection.") : "",
    canApply: open, applyOff: !a.online, apply: () => ver && act.applyOpen(ver.versionId), applyWhy: open ? blocks.map((x) => ({ t: x })) : [],
    hasApplyWhy: open && blocks.length > 0,
  };
}

const fileIn = (act: Actions) => (e: { target?: { files?: FileList | null } }) => act.chooseFile(e?.target?.files?.[0] ?? null);

const IMPACT: Record<string, (i: ImpactItemView) => string> = {
  work_order_new_version: () => t("Crew: a new work order is needed, and the crew answers it."),
  work_order_needed: () => t("Crew: a work order is needed."),
  confirm_dates: () => t("Dates: confirm that the install date still holds."),
  no_schedule: () => t("Dates: set an install date."),
  readiness_cleared: (i) => tp("Readiness: re-check the {1} line before sign-off.", i.subject.replaceAll("_", " ")),
  schedule_next: () => t("Invoices: the final installment moves with the new contract. Payments shows the amounts."),
  first_schedule_binds_new_contract: () => t("Invoices: the first payment schedule binds to the new contract total."),
};
const AREA_WORD: Record<string, () => string> = { materials: () => t("Materials"), crew: () => t("Crew"), dates: () => t("Dates"), readiness: () => t("Readiness"), invoices: () => t("Invoices") };
const impactLine = (i: ImpactItemView): string => IMPACT[i.code]?.(i) ?? (i.area === "materials" ? t("Materials: check the order against the new lines.") : tp("{1}: check it against the new change order.", AREA_WORD[i.area]?.() ?? i.area));

/** One row for each distinct line: the server lists one item for each thing that moves, and "Materials: check the order against the new lines." is the same line nine times. */
const lines = (list: ImpactItemView[]): Array<{ t: string }> => [...new Set(list.map(impactLine))].map((x) => ({ t: x }));

export interface ApplySheets {
  bag: Bag;
  shp: Record<string, boolean>;
  pgBadA: Bag;
}

/** PG-85 and PG-86, on the version the open sheet names. */
export function applySheets(c: { money: (c: string | null | undefined) => string; signed: (c: string) => string; data: PageData; ui: UiState; act: Actions; jn: string; dayOf: (iso: string) => string; opts: (list: ReadonlyArray<readonly [string, string]>, key: string) => Array<{ label: string; pressed: string; pick: () => void }> }): ApplySheets {
  const { ui, act } = c;
  const orders = typeof c.data.changeOrders === "string" ? null : c.data.changeOrders;
  const sheet = ui.sheet;
  const ver = sheet === "up" || sheet === "ap" ? (orders?.changes.find((v) => v.versionId === ui.entId) ?? null) : null;
  const n = ver?.number ?? 0;
  const a = sheet === "ap" ? ui.apply : null;
  const files = ver?.returnFiles ?? [];
  // What the sheet says before and after a press: the server's own warnings once it has sent them (those not yet acknowledged), else the one thing the page already knows.
  const asked = a?.warnings ?? [];
  const pending = asked.filter((x) => !x.acknowledged);
  const blocks = pending.length > 0 ? pending.map((x) => x.text) : files.length === 0 ? [NO_SIGNED_FORM()] : [];
  const base = ver && orders ? (orders.contractVersionId === orders.root?.versionId ? (orders.root?.number ?? null) : (orders.changes.find((v) => v.versionId === orders.contractVersionId)?.number ?? null)) : null;
  const items = orders?.impact ?? [];
  const bag: Bag = {
    // PG-85: the signed form
    pgSgH: ver ? tp("Upload the signed form · change order v{1}", n) : "", pgHows: sheet === "up" ? c.opts(HOWS, "how") : [], pgSgLabel: ui.busy ? t("Recording…") : t("Record"), pgSgSave: act.save,
    // PG-86: apply
    pgApH: ver ? tp("Apply change order v{1} · {2}", n, c.jn) : "",
    pgApVer: ver ? (base === null ? tp("Change order v{1}", n) : tp("Change order v{1}, amends v{2}", n, base)) : "",
    pgApOld: ver ? c.money(ver.oldTotal) : "", pgApChg: ver ? c.signed(ver.change) : "", pgApNew: ver ? c.money(ver.newTotal) : "",
    pgApSched: lines(items.filter((i) => i.area === "invoices")),
    pgApUntil: !a ? "" : a.state === "loading" ? t("Reading the change order…") : a.state === "failed" ? a.message : a.until ? tp("Price valid until {1}, set when it was approved.", dayText(a.until)) : t("No valid-until date on this version."),
    pgApImpact: lines(items.filter((i) => i.area !== "invoices")),
    pgApBlocks: blocks.map((x) => ({ t: x })), pgApBlocked: sheet === "ap" && blocks.length > 0, pgApOff: ui.busy || a?.state !== "ready",
    pgApLabel: ui.busy ? t("Applying…") : pending.length > 0 ? t("Acknowledge and apply") : t("Apply"), pgApSave: act.save,
    // The generated page's file input is shared by the sheets that take a file; PG-85's is this one.
    ...(sheet === "up" ? { pgFileAsk: () => {}, pgFileIn: fileIn(act), pgFileName: ui.file ? `${ui.file.name} · ${sizeText(ui.file.size)}` : "", pgFileHint: true } : {}),
  };
  return { bag, shp: { PG85: sheet === "up", PG86: sheet === "ap" }, pgBadA: { file: ui.err.file ? "true" : "false", how: ui.err.how ? "true" : "false" } };
}

// ---------- the impact tiles ----------

export interface TileCtx {
  role: string;
  data: PageData;
  act: Actions;
  tabHref: (k: string) => string;
  /** Whether the role may open a tab of the job (the access answer). */
  mayOpen: (k: string) => boolean;
}

/** The newest applied change order: its number when the viewer's read names it (the Owner and Admins), else null with `applied` true; or none. */
export function appliedChange(data: PageData): { applied: boolean; number: number | null } {
  const orders: ChangeOrdersBody | null = typeof data.changeOrders === "string" ? null : data.changeOrders;
  const done = orders?.changes.filter((v) => v.state === "accepted").sort((x, y) => y.number - x.number)[0];
  if (done) return { applied: true, number: done.number };
  const reqs = typeof data.changes === "string" ? [] : data.changes.changeRequests;
  return { applied: !orders && reqs.some((r) => r.status === "priced" && typeof r.price !== "string" && r.price.state === "accepted"), number: null };
}

const goTo = (id: string) => () => {
  if (typeof document === "undefined") return;
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ block: "start" });
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus();
};

export function impactTiles(c: TileCtx): Bag {
  const { data, role } = c;
  const { applied, number } = appliedChange(data);
  const read = typeof data.changes !== "string" && (role !== "owner_admin" || typeof data.changeOrders !== "string");
  if (!applied) return { pgTiles: [], pgTilesOn: false, pgTilesNone: read };
  // One whole sentence for each, so that each translates as a sentence.
  const CHECK: Record<string, [() => string, (n: number) => string]> = {
    order: [() => t("Check the order against the applied change order."), (n) => tp("Check the order against change order v{1}.", n)],
    workOrder: [() => t("Check the work order against the applied change order."), (n) => tp("Check the work order against change order v{1}.", n)],
    dates: [() => t("Check the install dates against the applied change order."), (n) => tp("Check the install dates against change order v{1}.", n)],
    readiness: [() => t("Check the readiness lines against the applied change order."), (n) => tp("Check the readiness lines against change order v{1}.", n)],
    invoices: [() => t("Check the invoices against the applied change order."), (n) => tp("Check the invoices against change order v{1}.", n)],
  };
  const against = (what: string) => (number === null ? CHECK[what]![0]() : CHECK[what]![1](number));
  const rdy = typeof data.readiness === "string" ? null : data.readiness;
  const notReady = rdy ? rdy.facts.filter((f) => f.status !== "ready").length : 0;
  const wos = typeof data.workOrders === "string" ? null : data.workOrders;
  const wo = wos ? (wos.workOrders.find((w) => w.id === wos.headId) ?? null) : null;
  const crewText = !wos ? against("workOrder") : !wo ? t("No work order is published yet.") : number === null ? against("workOrder") : wo.content.contractVersionNumber >= number ? tp("Work order v{1} is made from contract v{2}, which holds this change.", wo.number, wo.content.contractVersionNumber) : tp("A new work order is needed: work order v{1} was made from contract v{2}.", wo.number, wo.content.contractVersionNumber);
  const owner = role === "owner_admin";
  const link = (k: string, lab: string) => (c.mayOpen(k) ? { href: c.tabHref(k), lab } : { href: "", lab: "" });
  const tiles = [
    { k: t("Materials"), t: against("order"), who: t("the General contractor"), ...link("materials", t("Open Materials")), go: () => {}, show: true },
    { k: t("Crew"), t: crewText, who: t("the Owner or the General contractor"), href: "", lab: t("Go to the work order"), go: goTo("pg-crew-h"), show: true },
    { k: t("Dates"), t: against("dates"), who: t("the Owner or the General contractor"), href: "", lab: t("Go to the schedule"), go: goTo("pg-sch-h"), show: true },
    { k: t("Readiness"), t: !rdy ? against("readiness") : notReady === 0 ? t("Every readiness line is ready.") : tp("{1} of {2} readiness lines are not ready.", notReady, rdy.facts.length), who: t("the Owner"), href: "", lab: t("Go to readiness"), go: goTo("pg-rd-h"), show: role !== "estimator" },
    { k: t("Invoices"), t: against("invoices"), who: t("the Owner"), ...link("payments", t("Open Payments")), go: () => {}, show: owner },
  ].filter((x) => x.show).map((x) => ({ k: x.k, t: x.t, whoLine: tp("Who acts on it: {1}", x.who), isLink: !!x.href, btn: !x.href && !!x.lab, href: x.href, lab: x.lab, go: x.go }));
  return { pgTiles: tiles, pgTilesOn: tiles.length > 0, pgTilesNone: false };
}
