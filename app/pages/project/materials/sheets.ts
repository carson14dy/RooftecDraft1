// The Materials page's controls and sheets (A35a, P3): who may act, the Order card's buttons, the Supplier card's, the line sheet's actions and
// the sheets that record (Place order, Confirm delivery, Move delivery, Record delivery, the small line sheet, Change supplier, Add a supplier).
// Pure, on A28's pattern: it reads the model and the typed state and returns bag keys; what a control does is Materials.tsx's (./save.ts).
// The role rule is the design's, cut down by what the server's access table gives this person, so no control is drawn that the route would refuse.
import type { Bag } from "../../../ui/runtime";
import type { MemberRole } from "../../../lib/viewer";
import { kitLive } from "../../../shell/kit-text";
import { parseDay, placeTotal, priceText } from "./actions";
import type { Model, Row } from "./bag";
import type { MaterialsBody, OrderView, ReceiptDoc, ScheduleEntry, SupplierView } from "./data";
import { costSheets, tabKeys } from "./costs";
import type { Actions, UiState } from "./ui";
import { t, tp } from "./words";

export interface Gates {
  /** The Owner or an Admin, or the General contractor, with Materials at Full: places orders, records events, changes the supplier and the mode. */
  place: boolean;
  /** The same two, with Production at Full: the delivery day (the schedule route's own guard). */
  sched: boolean;
  /** Move delivery: the Owner, or the General contractor on a job assigned to him (the design's rule; the route has no assignment check, A36a's). */
  move: boolean;
  /**
   * Files the job's photos of a delivery, a return and a receipt, and so records a return and the receipt photo (A35b): the Owner or an Admin, with
   * Materials at Full. The General contractor may not file those kinds (job-documents, 403), so he gets neither control; his return waits for Carson.
   */
  file: boolean;
}
export function gatesOf(role: MemberRole, levels: Record<string, string> | null, assigned: boolean | null): Gates {
  const doer = role === "owner_admin" || role === "general_contractor";
  const full = (area: string) => (levels ? levels[area] === "full" : true);
  const sched = doer && full("production");
  return { place: doer && full("materials"), sched, move: sched && (role === "owner_admin" || assigned === true), file: role === "owner_admin" && full("materials") };
}

export interface SheetCtx {
  jobNumber: string;
  gates: Gates;
  ui: UiState;
  act: Actions;
  m: Model;
  body: MaterialsBody;
  exec: OrderView | null;
  dv: ScheduleEntry | null;
  /** The schedule was read (a day that is not there is then "not set", not unknown). */
  scheduleRead: boolean;
  today: string | null;
  sup: SupplierView | null | "withheld";
  usd: (cents: string | bigint) => string;
  day: (d: string) => string;
  /** The line's name for the sheets' titles. */
  rowOf: (id: string) => Row | undefined;
  /** The person's role (the Costs controls and the margin line follow it). */
  role: MemberRole;
  /** The Costs tab is open to this person (a reader of prices or of cost). */
  showCosts: boolean;
  /** The job's receipt photos; null or absent: not read. */
  receiptDocs?: readonly ReceiptDoc[] | null;
}

const WHAT = [t("Color"), t("Product"), t("Damaged"), t("Other")];
const REASONS: ReadonlyArray<readonly [string, string]> = [["weather", t("Weather")], ["crew", t("Crew")], ["materials", t("Materials")], ["customer", t("Customer")]];
const KINDS: ReadonlyArray<readonly [string, string]> = [["menards", t("Store pickup")], ["local", t("Local supplier")], ["other", t("Other")]];
const PG_FIELDS = ["units", "what", "offer", "photo", "note", "line", "sup", "mode", "date", "ref", "sub", "tax", "total", "rebate", "amount", "day", "inv", "file"];
const STALE = () => t("This changed since you opened it. Reload to see the latest, then try again.");

/**
 * The rows Record delivery lists: bought, with units still open. A row folds the lines that reorder it, which sit on orders of their own, so the
 * row's own order being complete (its units shorted and reordered) does not close the row: only "no unit open" does, and that is the server's count.
 */
export const recRows = (m: Model): Row[] => m.rows.filter((r) => r.bought && r.figs !== null && r.figs.open > 0n);
/** Record delivery is offered to the doers while a bought line has units open, and never while the hold stands. */
export const canRecord = (m: Model, gates: Gates): boolean => gates.place && !m.held && recRows(m).length > 0;

export function sheetKeys(c: SheetCtx): Bag {
  const { ui, act, m, exec, gates } = c;
  const f = ui.f;
  const inF = (k: string) => (e: { target?: { value?: string } } | string) => act.field(k, typeof e === "string" ? e : (e?.target?.value ?? ""));
  const opts = (list: ReadonlyArray<readonly [string, string]>, key: string) => list.map(([v, label]) => ({ label, pressed: f[key] === v ? "true" : "false", pick: () => act.field(key, v) }));
  const bad = (k: string) => (ui.err[k] ? "true" : "false");
  const open = ui.sheet;
  const pg = open === "act" || open === "place" || open === "conf" || open === "sup" || open === "rcpt" || open === "cost";

  // ---- the Order card and the Supplier card
  const held = m.held;
  const known = exec ? exec.lines.filter((l) => l.ordered !== null).length : 0;
  const placeWhy = held ? t("Resolve the agreement hold first") : exec && known === 0 ? t("No line has a known quantity yet, so nothing can be ordered.") : "";
  const mayFul = gates.place && !!exec && exec.fulfilment === "undecided" && !exec.complete;
  const delShown = m.bought && !!exec && !exec.complete && exec.effectiveFulfilment === "delivery" && !!c.dv;
  const noDay = m.bought && !!exec && !exec.complete && exec.effectiveFulfilment !== "undecided" && c.scheduleRead && !c.dv;
  const out: Bag = {
    pgPlaceOn: !!exec && !m.bought && gates.place, pgPlaceRead: !!exec && !m.bought && !gates.place, pgPlaceReadText: t("Not ordered yet. The Owner or the General contractor places the order."),
    pgPlaceWhy: placeWhy, pgPlaceOff: placeWhy !== "" || ui.busy, pgPlaceGo: () => act.open("place"),
    pgFulDo: mayFul, pgFulRead: !!exec && !mayFul, pgFulOff: false,
    pgFuls: (["pickup", "delivery", "undecided"] as const).map((v) => ({ label: v === "pickup" ? t("Pickup") : v === "delivery" ? t("Delivery") : t("Undecided"), pressed: exec && exec.effectiveFulfilment === v ? "true" : "false", pick: () => act.quick({ kind: "fulfil", value: v }) })),
    pgConfOn: delShown && c.dv!.status !== "confirmed" && gates.sched, pgMoveOn: (delShown || noDay) && gates.move, pgConfGo: () => act.open("conf"), pgMoveGo: () => act.open("move"),
    pgSupChange: gates.place && !!exec && !exec.complete && !!c.sup && c.sup !== "withheld", pgSupAdd: gates.place, pgSupChangeGo: () => act.open("sup", { f: { sup: exec?.effectiveSupplierId ?? "" } }), pgSupAddGo: () => act.open("supadd", { f: { kind: "menards" } }),
  };

  // ---- the line sheet's actions (what the Owner and the General contractor record) and its decisions
  const row = ui.line ? c.rowOf(ui.line) : undefined;
  if (row) {
    const fg = row.figs;
    // Nothing to record once no unit is open, none is short or cancelled and unreordered, and no substitution waits (the row, reorder lines folded in).
    const can = gates.place && row.bought && fg !== null && !(fg.open === 0n && fg.reorderable === 0n && fg.pending === 0n);
    const mk = (label: string, off: boolean, why: string, go: () => void) => ({ label, off, why: off ? why : "", go });
    const none = t("Nothing open on this line.");
    const acts = can && fg
      ? [
          mk(t("Delivered wrong…"), fg.open === 0n, none, () => act.open("act", { mode: "wrong", row: row.id })),
          mk(t("Mark short…"), fg.open === 0n, none, () => act.open("act", { mode: "short", row: row.id, f: { units: fg.open.toString() } })),
          mk(t("Cancelled by the store…"), fg.open === 0n, none, () => act.open("act", { mode: "cancel", row: row.id, f: { units: fg.open.toString() } })),
          mk(t("Reorder") + "…", fg.reorderable === 0n, t("Nothing short or cancelled to reorder. Delivered units are never reordered."), () => act.open("act", { mode: "reorder", row: row.id, f: { units: fg.reorderable.toString() } })),
        ]
      : [];
    // A return needs its photo, which only the Owner and an Admin file (A35b): the General contractor's line sheet has no return control. It stands
    // beside the others, not under them: a line delivered in full has nothing open and can still be returned.
    if (gates.file && row.bought && fg !== null) acts.push(mk(t("Record a return…"), fg.returnable === 0n, t("Nothing delivered on this line to return."), () => act.open("act", { mode: "return", row: row.id })));
    const decs = can && fg && fg.pending > 0n ? [{ t: tp("{1} units substituted, waiting for a decision", fg.pending.toString()), ok: () => act.quick({ kind: "accept", row: row.id }), no: () => act.open("act", { mode: "refuse", row: row.id, f: { units: fg.pending.toString() } }) }] : [];
    const readT = !gates.place ? t("You can read this line. The Owner and the General contractor record what happens to it.")
      : fg === null ? t("The quantity is unknown, so nothing can be recorded on this line yet.")
      : !row.bought ? (row.order.source === "change_order" ? t("This line is added to the order from a change order.") : held ? t("Nothing is recorded while the hold stands.") : t("Nothing is recorded until the order is placed."))
      : t("Nothing more to record on this line.");
    Object.assign(out, { pgLnActs: acts, pgLnActsOn: acts.length > 0, pgLnDecs: decs, pgLnDecOn: decs.length > 0, pgLnRead: acts.length === 0 && decs.length === 0, pgLnReadT: readT });
  }

  // ---- the small line sheet (PG-ACT)
  // A return opened from the Returns tab with several lines to choose from has no row yet: the person picks the line (f.line) first.
  const ar = open === "act" ? c.rowOf(ui.actRow || f.line || "") : undefined;
  if (open === "act" && ui.mode && (ar || ui.mode === "return")) {
    const mode = ui.mode;
    const fg = ar?.figs ?? null;
    const cap = fg ? (mode === "reorder" ? fg.reorderable : mode === "refuse" ? fg.pending : mode === "return" ? fg.returnable : fg.open) : 0n;
    const u = /^\d+$/.test(f.units ?? "") ? Number(f.units) : 0;
    const title = { wrong: t("Delivered wrong"), short: t("Mark short"), cancel: t("Cancelled by the store"), reorder: t("Reorder"), refuse: t("Refuse the substitution"), return: t("Record a return") }[mode];
    const pick = mode === "return" && !ui.actRow;
    Object.assign(out, {
      pgActTitle: ar ? `${title} · ${ar.label}` : title, pgActPick: pick,
      pgActLines: pick ? m.rows.filter((r) => r.figs !== null && r.figs.returnable > 0n).map((r) => ({ label: tp("{1} · {2} can be returned", r.label, r.figs!.returnable.toString()), pressed: f.line === r.id ? "true" : "false", pick: () => { act.field("line", r.id); act.field("units", ""); } })) : [],
      pgActHint: !ar ? t("Choose the line first.") : mode === "reorder" ? tp("You can reorder up to {1}.", cap.toString()) : mode === "refuse" ? tp("{1} substituted units wait for a decision. Say why in the note.", cap.toString()) : mode === "return" ? tp("{1} delivered on this line can be returned.", cap.toString()) : tp("{1} open on this line.", cap.toString()),
      pgActWhat: mode === "wrong", pgWhats: opts(WHAT.map((w) => [w, w] as const), "what"), pgActOffer: false, pgActPhoto: mode === "wrong" || mode === "return",
      pgPhotoLabel: ui.files.photo ? t("Choose another photo") : t("Add the photo"), pgPhotoOn: !!ui.files.photo, pgPhotoGo: () => act.pickFile("photo"),
      pgUnitsDown: () => act.field("units", String(Math.max(0, u - 1))), pgUnitsUp: () => act.field("units", String(u + 1)),
      pgActLabel: ui.busy ? t("Saving…") : { wrong: t("Record"), short: t("Mark short"), cancel: t("Record"), reorder: t("Reorder"), refuse: t("Refuse"), return: t("Record the return") }[mode], pgActSub: "", pgActSubOn: false, pgActSave: act.save,
    });
  }

  // ---- Place order (PG-71)
  if (open === "place" && exec) {
    const sups = c.body.suppliers.filter((s) => s.active || s.id === f.sup);
    const rows = exec.lines.map((l) => {
      const typed = f["pp:" + l.id] ?? "";
      const p = priceText(typed);
      const e = ui.err["pp:" + l.id] ?? "";
      const unit = l.unitPrice && l.unitPrice.known ? c.usd(l.unitPrice.cents) : "";
      return {
        name: l.label, qtyT: l.ordered === null ? t("quantity unknown") : `${l.ordered} × ${l.unit}`, ps: l.ordered === null ? t("Not placed") : unit ? tp("Pricebook price {1}", unit) : t("No pricebook price"),
        psCls: "kit-pill is-draft" + (l.ordered === null || !unit ? " pg-pu" : ""), id: "pg-f-pp-" + l.id, aria: tp("Price paid per unit: {1}", l.label), v: typed, bad: e ? "true" : "false", err: e, errOn: !!e, in: inF("pp:" + l.id),
        units: l.ordered === null ? null : BigInt(l.ordered), price: p.ok ? p.value : null,
      };
    });
    const tot = placeTotal(rows.map((r) => ({ units: r.units, price: r.price })));
    const modes: ReadonlyArray<readonly [string, string]> = exec.fulfilment === "undecided" ? [["pickup", t("Pickup")], ["delivery", t("Delivery")]] : [[exec.effectiveFulfilment, exec.effectiveFulfilment === "pickup" ? t("Pickup") : t("Delivery")]];
    Object.assign(out, {
      pgSups: sups.map((s) => ({ label: `${s.name} · ${KINDS.find((k) => k[0] === s.kind)?.[1] ?? t("Other")}`, pressed: f.sup === s.id ? "true" : "false", pick: () => act.field("sup", s.id) })),
      pgModes: opts(modes, "mode"), pg71Lines: rows,
      pg71Total: tot.total !== null ? c.usd(tot.total) : tot.sofar > 0n ? tp("Known so far {1} (order total unknown)", c.usd(tot.sofar)) : t("unknown: no line has both a quantity and a price"),
      pgPlaceLabel: ui.busy ? t("Recording…") : t("Record the purchase"), pg71Save: act.save,
    });
  }

  // ---- Confirm delivery (PG-CONF)
  if (open === "conf") {
    Object.assign(out, {
      pgConfWhat: c.dv ? tp("Delivery on {1}", c.day(c.dv.startsOn)) : "", pgFileName: ui.files.confirm ?? t("No file chosen"), pgFileHint: false, pgFileAsk: () => {},
      pgFileIn: (e: { target?: { files?: FileList | null } }) => act.fileChosen("confirm", e?.target?.files?.[0]), pgConfLabel: ui.busy ? t("Confirming…") : t("Confirm"), pgConfSave: act.save,
    });
  }

  // ---- Change supplier (PG-SUP)
  if (open === "sup") {
    Object.assign(out, {
      pgSups: c.body.suppliers.filter((s) => s.active || s.id === f.sup).map((s) => ({ label: `${s.name} · ${KINDS.find((k) => k[0] === s.kind)?.[1] ?? t("Other")}`, pressed: f.sup === s.id ? "true" : "false", pick: () => act.field("sup", s.id) })),
      pgBusyLabel: ui.busy ? t("Saving…") : t("Save"), pgSupSave: act.save,
    });
  }

  // ---- the PG sheets' shared keys
  Object.assign(out, {
    pgF: { units: "", note: "", offer: "", date: "", ref: "", sub: "", tax: "", total: "", rebate: "", amount: "", day: "", ...f }, pgErr: ui.err,
    ...kitLive(c.today), pgBadA: Object.fromEntries(PG_FIELDS.map((k) => [k, bad(k)])), pgMsg: pg ? ui.msg : "", pgIn: Object.fromEntries(["units", "note", "offer", "date", "ref", "sub", "tax", "total", "rebate", "amount", "day"].map((k) => [k, inF(k)])),
    pgSaveOff: ui.busy, pgOffLine: "", kitStale: pg && ui.stale, pgStaleLine: STALE(), pgStaleOrder: STALE(), pgStaleDel: STALE(), pgStaleSup: STALE(), pgStaleCosts: STALE(), pgStaleReload: act.reload, kitStaleKeep: act.keep,
  });

  // ---- the kit sheets (_shell/Sheets.tsx): Record delivery P-73, Add a supplier P-75, Move delivery P-76
  const kit = (id: string, title: string, width: number, aria: string, on: string): Bag => ({ kitSheetS: true, kitSheetId: id, kitSheetTitle: title, kitSheetW: `width:${width}px`, kitCloseAria: aria, kitOn: { [on]: true } });
  if (open === "rec") {
    const rows = recRows(m);
    const q = (r: Row) => f["q:" + r.id] ?? r.figs!.open.toString();
    const n = (r: Row) => (/^\d+$/.test(q(r).trim()) ? Number(q(r).trim()) : 0);
    const left = rows.filter((r) => BigInt(n(r)) < r.figs!.open).map((r) => tp("{1}: {2} of {3} delivered, {4} open", r.label, (r.figs!.delivered + BigInt(n(r))).toString(), r.qty === null ? t("unknown") : r.qty.toString(), (r.figs!.open - BigInt(n(r))).toString()));
    Object.assign(out, kit("P-73", tp("Record delivery · {1}", c.jobNumber), 520, t("Close record delivery"), "P73"), {
      kitDv: {
        intro: t("Each line starts at what is still open on the order."), photo: !!ui.files.drop, photoName: ui.files.drop ?? "", photoLabel: ui.files.drop ? t("Choose another photo") : t("Add a photo of the drop"), sum: left.length ? left.join(" · ") : t("Every line arrives in full."),
        label: ui.busy ? t("Saving…") : t("Record delivery"),
        lines: rows.map((r) => ({ name: r.label, unit: r.unit, open: r.figs!.open.toString(), v: q(r), fid: "kit-f-q-" + r.id, bad: ui.err["q:" + r.id] ? "true" : "false", err: ui.err["q:" + r.id] ?? "",
          down: () => act.field("q:" + r.id, String(Math.max(0, n(r) - 1))), up: () => act.field("q:" + r.id, String(n(r) + 1)), set: inF("q:" + r.id) })),
      },
      kitDvPhoto: () => act.pickFile("drop"), kitDvSave: act.save, kitF: { note: f.note ?? "" }, kitIn: { note: inF("note") }, kitOffHold: ui.busy, kitOffLine: ui.msg,
    });
  }
  if (open === "supadd") {
    Object.assign(out, kit("P-75", t("Add a supplier"), 440, t("Close add a supplier"), "P75"), {
      kitF: { sname: f.sname ?? "", phone: f.phone ?? "", note: f.note ?? "" }, kitBad: { sname: bad("sname") }, kitErr: { sname: ui.err.sname ?? "" },
      kitIn: { sname: inF("sname"), phone: inF("phone"), note: inF("note") }, kitSu: { kinds: opts(KINDS, "kind"), label: ui.busy ? t("Saving…") : t("Save") }, kitSuSave: act.save, kitOffHold: ui.busy, kitOffLine: ui.msg,
    });
  }
  if (open === "move") {
    Object.assign(out, kit("P-76", tp("Reschedule the delivery · {1}", c.jobNumber), 480, t("Close reschedule the delivery"), "P76"), {
      kitRs: { now: c.dv ? tp("Delivery on {1}", c.day(c.dv.startsOn)) : t("Delivery day not set."), firstLabel: t("New delivery date"), clash: "", both: false, apart: false, reasons: opts(REASONS, "reason"), label: ui.busy ? t("Moving…") : c.dv ? t("Move the date") : t("Set the date") },
      kitF: { date: f.date ?? "", note: f.note ?? "", together: false }, kitTog: {}, kitBad: { date: bad("date"), ddate: "false" }, kitErr: { date: ui.err.date ?? "", ddate: "", reason: ui.err.reason ?? "" },
      kitIn: { date: inF("date"), ddate: inF("ddate"), note: inF("note") }, kitMsg: ui.msg, kitRsSave: act.save, kitOffHold: ui.busy, kitOffLine: "",
    });
  }
  // ---- A35b: the receipt photo, the Returns control and the Costs tab (./costs.ts)
  Object.assign(out, tabKeys(c), costSheets(c, (x) => c.usd(x)));
  return out;
}

/** The text a typed day is read from, for the sheets' own checks (Place order: today or later; Move: after today). */
export function dayProblem(text: string, today: string, after: boolean): { day: string | null; err: string } {
  const d = parseDay(text, today);
  if (d === null) return { day: null, err: t("Enter the day, like Dec 18.") };
  if (after ? d <= today : d < today) return { day: null, err: after ? t("Pick a day after today.") : t("Pick today or a later day.") };
  return { day: d, err: "" };
}
