// What each sheet's Save does on the Materials page (A35a, P3): read the typed values, say what is wrong with them, and write in the order the
// brief gives. Pure over its input and `fetch`, so a test can run every path. A refusal never closes a sheet; a write that landed is never
// taken back by the page (Place order: the purchase first, and when the delivery day fails the purchase stands and the page says so).
import { creditRoom, dollars, receiptTotalsAgree } from "@rooftec/domain";

import {
  allocate, amountText, centsText, dayBody, fileProblem, headOf, type JobFileKind, keyFor, type KeyBook, moveBody, parseDay, type PickedFile, placeOrder, priceText, receiptBody, refusal,
  supplierCostBody, uploadDeliveryPhoto, writeEvent, writeReceipt, writeReorder, writeSchedule, writeSetting, writeSupplier, writeSupplierCost, confirmBody, type Fetch,
} from "./actions";
import type { Model, Row } from "./bag";
import { invoicesOf } from "./costs";
import type { Figures, MaterialsBody, OrderView, ScheduleEntry } from "./data";
import { dayProblem, recRows } from "./sheets";
import type { FileSlot, Quick, UiState } from "./ui";
import { t, tp } from "./words";

export interface SaveEnv {
  f: Fetch;
  jobId: string;
  today: string;
  ui: UiState;
  files: Partial<Record<FileSlot, PickedFile>>;
  keys: KeyBook;
  /** Documents already filed for a chosen file (by its name and size), so a retry after a failed write does not file it again. */
  filed: Map<string, string>;
  m: Model;
  body: MaterialsBody;
  exec: OrderView | null;
  dv: ScheduleEntry | null;
  /** The delivery entry that heads its kind, a cancelled one included: every write names it as `expectedHeadEntryId` (the server answers schedule_moved otherwise). */
  head: ScheduleEntry | null;
  /** The General contractor may not file a delivery photo (job-documents refuses him, 403): no sheet files a file for him (Confirm delivery, Record delivery, a wrong delivery), and none is sent. */
  noConfirmFile?: boolean;
}

export type Outcome =
  | { done: true; notice: string; /** The Place order day that did not save: the page offers Move delivery. */ offerMove?: boolean }
  | { done: false; err?: Record<string, string>; msg?: string; stale?: boolean; /** Something landed before the refusal: read the order again. */ reload?: boolean };

const fail = (err: Record<string, string>, msg = ""): Outcome => ({ done: false, err, msg: msg || (Object.keys(err).length > 1 ? tp("Fix the {1} marked fields. Nothing was recorded.", Object.keys(err).length) : "") });
const noRow = (): Outcome => ({ done: false, msg: t("This line is not on the order any more. Close the sheet and read the page again.") });
const units = (s: string): bigint | null => (/^\d{1,7}$/.test(s.trim()) ? BigInt(s.trim()) : null);

async function fileOf(env: SaveEnv, slot: FileSlot, kind: JobFileKind = "delivery_photo"): Promise<{ id: string | null } | { err: string }> {
  const file = env.noConfirmFile ? undefined : env.files[slot]; // never a file for the General contractor
  if (!file) return { id: null };
  const sig = `${slot}:${kind}:${file.name}:${file.size}`;
  const had = env.filed.get(sig);
  if (had) return { id: had };
  const up = await uploadDeliveryPhoto(env.f, env.jobId, file, keyFor(env.keys, "file:" + sig, { sig }), kind);
  if (!up.ok) return { err: refusal(up).text };
  env.filed.set(sig, up.body.document.id);
  return { id: up.body.document.id };
}

/** Save the open sheet. */
export async function saveSheet(env: SaveEnv): Promise<Outcome> {
  switch (env.ui.sheet) {
    case "place": return savePlace(env);
    case "conf": return saveConfirm(env);
    case "move": return saveMove(env);
    case "rec": return saveRecord(env);
    case "act": return saveAct(env);
    case "sup": return saveSupplier(env);
    case "supadd": return addSupplier(env);
    case "rcpt": return saveReceipt(env);
    case "cost": return saveCost(env);
    default: return { done: false };
  }
}

async function savePlace(env: SaveEnv): Promise<Outcome> {
  const { ui, exec } = env;
  if (!exec) return noRow();
  const f = ui.f;
  const err: Record<string, string> = {};
  if (!f.sup) err.sup = t("Choose the supplier.");
  if (f.mode !== "pickup" && f.mode !== "delivery") err.mode = t("Choose pickup or delivery.");
  const d = dayProblem(f.date ?? "", env.today, false);
  if (d.err) err.date = d.err;
  if (!(f.ref ?? "").trim()) err.ref = t("Enter the store’s order reference.");
  const lines: Array<{ lineId: string; price: string | null }> = [];
  for (const l of exec.lines) {
    const p = priceText(f["pp:" + l.id] ?? "");
    if (!p.ok) err["pp:" + l.id] = p.err;
    else if (l.ordered === null) {
      if (p.value !== null) err["pp:" + l.id] = t("The quantity is unknown, so nothing is placed on this line.");
    } else lines.push({ lineId: l.id, price: p.value });
  }
  if (lines.length === 0) return fail(err, t("No line has a known quantity yet, so nothing can be ordered."));
  if (Object.keys(err).length) return fail(err);
  const head = headOf(env.head);
  const input = { today: env.today, reference: f.ref!.trim(), supplierId: f.sup!, fulfilment: f.mode as "pickup" | "delivery", expectedSettingId: exec.settingId, lines, day: d.day!, head };
  const key = keyFor(env.keys, "place:" + exec.id, input);
  const dayKey = keyFor(env.keys, "day:" + exec.id, { day: d.day, head: head?.id ?? null });
  const r = await placeOrder(env.f, { orderId: exec.id, jobId: env.jobId }, { ...input, key, dayKey });
  if (!r.ok) return { done: false, msg: r.refusal.text, stale: r.refusal.stale };
  if (typeof r.day === "object") return { done: true, offerMove: true, notice: tp("Purchase recorded. The delivery day was not saved: {1}", r.day.failed) };
  return { done: true, notice: t("Purchase recorded.") };
}

async function saveConfirm(env: SaveEnv): Promise<Outcome> {
  const { ui, dv } = env;
  const note = (ui.f.note ?? "").trim();
  const err: Record<string, string> = {};
  if (!note) err.note = t("Say who confirmed it and how.");
  const file = env.noConfirmFile ? undefined : env.files.confirm;
  if (file && fileProblem(file)) err.file = fileProblem(file);
  if (Object.keys(err).length) return fail(err);
  const head = headOf(dv);
  if (!head) return { done: false, msg: t("There is no delivery day to confirm."), stale: true };
  const doc = env.noConfirmFile ? { id: null } : await fileOf(env, "confirm");
  if ("err" in doc) return { done: false, msg: doc.err };
  const key = keyFor(env.keys, "conf:" + head.id, { note, doc: doc.id });
  const r = await writeSchedule(env.f, env.jobId, confirmBody(key, head, note, doc.id));
  if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale };
  return { done: true, notice: t("Delivery confirmed.") };
}

async function saveMove(env: SaveEnv): Promise<Outcome> {
  const { ui } = env;
  const head = headOf(env.head);
  const err: Record<string, string> = {};
  const d = dayProblem(ui.f.date ?? "", env.today, true);
  if (d.err) err.date = d.err;
  if (head && !ui.f.reason) err.reason = t("Choose a reason.");
  if (Object.keys(err).length) return fail(err);
  const key = keyFor(env.keys, "move:" + (head?.id ?? "first"), { day: d.day, reason: ui.f.reason ?? "" });
  const r = await writeSchedule(env.f, env.jobId, moveBody(key, head, d.day!, ui.f.reason ?? ""));
  if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale };
  return { done: true, notice: head ? t("Delivery moved. A move clears the confirmation.") : t("Delivery day saved.") };
}

/** Write one kind of event over the lines of a folded row, one request per line, each with its own key. Stops at the first refusal. */
async function eventsOver(env: SaveEnv, row: Row, n: bigint, kind: string, room: (f: Figures) => string, extra: { note?: string | null; doc?: string | null }): Promise<{ ok: true } | { ok: false; text: string; stale: boolean; landed: number }> {
  const parts = allocate(row.members, n, room);
  if (!parts) return { ok: false, text: t("That is more than this line can take."), stale: true, landed: 0 };
  let landed = 0;
  for (const p of parts) {
    const body = { kind, units: p.units.toString(), occurredOn: env.today, ...(extra.note ? { note: extra.note } : {}), ...(extra.doc ? { jobDocumentId: extra.doc } : {}) };
    const r = await writeEvent(env.f, p.lineId, { idempotencyKey: keyFor(env.keys, `ev:${kind}:${p.lineId}`, body), ...body });
    if (!r.ok) return { ok: false, text: refusal(r).text, stale: refusal(r).stale, landed };
    landed += 1;
  }
  return { ok: true };
}

async function saveRecord(env: SaveEnv): Promise<Outcome> {
  const { ui } = env;
  const rows = recRows(env.m);
  const err: Record<string, string> = {};
  const todo: Array<{ row: Row; n: bigint }> = [];
  for (const r of rows) {
    const raw = ui.f["q:" + r.id] ?? r.figs!.open.toString();
    const n = units(raw);
    if (n === null) err["q:" + r.id] = t("Enter a whole number.");
    else if (n > r.figs!.open) err["q:" + r.id] = t("That is more than is open on this line.");
    else if (n > 0n) todo.push({ row: r, n });
  }
  if (Object.keys(err).length) return fail(err);
  if (todo.length === 0) return { done: false, msg: t("Enter what came on at least one line.") };
  const file = env.files.drop;
  if (file && fileProblem(file)) return { done: false, msg: fileProblem(file) };
  const doc = await fileOf(env, "drop");
  if ("err" in doc) return { done: false, msg: doc.err };
  // No receivedAs is sent: the server reads the order's effective mode for the Owner, and the General contractor's delivery on an order made undecided writes no day by design.
  const note = (ui.f.note ?? "").trim();
  let landed = 0;
  for (const x of todo) {
    const r = await eventsOver(env, x.row, x.n, "delivered", (f) => f.outstanding, { note: note || null, doc: doc.id });
    if (!r.ok) return { done: false, msg: tp("{1} of {2} lines were recorded. {3}", landed, todo.length, r.text), stale: r.stale, reload: landed > 0 };
    landed += 1;
  }
  return { done: true, notice: t("Delivery recorded.") };
}

const KIND = { wrong: "delivered_wrong", short: "shorted", cancel: "cancelled_by_supplier", refuse: "substitution_refused", return: "returned" } as const;

async function saveAct(env: SaveEnv): Promise<Outcome> {
  const { ui } = env;
  const mode = ui.mode;
  // A return from the Returns tab names its line in the sheet (f.line) when the page had several to choose from.
  const row = env.m.rows.find((r) => r.id === (ui.actRow || (mode === "return" ? ui.f.line : "")));
  if (mode === "return" && !ui.actRow && !ui.f.line) return fail({ line: t("Choose the line.") });
  if (!row || !row.figs || !mode) return noRow();
  const fg = row.figs;
  const cap = mode === "reorder" ? fg.reorderable : mode === "refuse" ? fg.pending : mode === "return" ? fg.returnable : fg.open;
  const n = units(ui.f.units ?? "");
  const err: Record<string, string> = {};
  if (n === null || n < 1n) err.units = t("Enter a whole number of units, 1 or more.");
  else if (n > cap) err.units = mode === "reorder" ? tp("You can reorder up to {1}.", cap.toString()) : mode === "return" ? tp("More than was delivered. {1} can be returned.", cap.toString()) : t("That is more than is open on this line.");
  const typed = (ui.f.note ?? "").trim();
  if (mode === "wrong" && !ui.f.what) err.what = t("Say what was wrong.");
  // The General contractor cannot file the photo (delivery_photo is the Owner's, an Admin's and Crew's): his wrong delivery is recorded without one.
  if (mode === "wrong" && !env.files.photo && !env.noConfirmFile) err.photo = t("Add a photo of what came.");
  if (mode === "refuse" && !typed) err.note = t("Say why it is refused.");
  // A return needs a photo of the slip or the items, and only the Owner and an Admin file it (return_photo): no control is drawn for the General contractor, and no write goes if one is forced.
  if (mode === "return" && env.noConfirmFile) return { done: false, msg: t("Only the Owner or an Admin records a return, with its photo.") };
  if (mode === "return" && !env.files.photo) err.photo = t("A return needs a photo of the slip or the items.");
  const file = env.noConfirmFile ? undefined : env.files.photo;
  if (file && fileProblem(file)) err.photo = fileProblem(file);
  if (Object.keys(err).length) return fail(err);
  const count = n!;
  if (mode === "reorder") {
    const parts = allocate(row.members, count, (f) => f.reorderable);
    if (!parts) return { done: false, msg: t("That is more than this line can take."), stale: true };
    for (const p of parts) {
      const body = { units: p.units.toString() };
      const r = await writeReorder(env.f, p.lineId, { idempotencyKey: keyFor(env.keys, "reorder:" + p.lineId, body), ...body });
      if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale, reload: parts[0] !== p };
    }
    return { done: true, notice: tp("{1} reordered on {2}.", count.toString(), row.label) };
  }
  const doc = (mode === "wrong" || mode === "return") && !env.noConfirmFile ? await fileOf(env, "photo", mode === "return" ? "return_photo" : "delivery_photo") : { id: null };
  if ("err" in doc) return { done: false, msg: doc.err };
  // The server refuses a return with no document; never send one without (the photo was required above).
  if (mode === "return" && !doc.id) return fail({ photo: t("A return needs a photo of the slip or the items.") });
  const note = mode === "wrong" ? [ui.f.what, typed].filter(Boolean).join(" · ") : typed;
  const room = (f: Figures) => (mode === "refuse" ? f.pendingSubstitution : mode === "return" ? f.fulfilled : f.outstanding);
  const r = await eventsOver(env, row, count, KIND[mode], room, { note: note || null, doc: doc.id });
  if (!r.ok) return { done: false, msg: r.text, stale: r.stale, reload: r.landed > 0 };
  return { done: true, notice: mode === "return" ? tp("{1} returned on {2}.", count.toString(), row.label) : mode === "wrong" ? tp("{1} delivered wrong on {2}. The line stays open.", count.toString(), row.label) : mode === "short" ? tp("{1} marked short on {2}.", count.toString(), row.label) : mode === "cancel" ? tp("{1} cancelled by the store on {2}.", count.toString(), row.label) : tp("Substitution refused on {1}.", row.label) };
}

/** Accept the substitution on a row: its pending units, at once. */
export async function acceptSubstitution(env: SaveEnv, rowId: string): Promise<Outcome> {
  const row = env.m.rows.find((r) => r.id === rowId);
  if (!row || !row.figs || row.figs.pending <= 0n) return noRow();
  const r = await eventsOver(env, row, row.figs.pending, "substitution_accepted", (f) => f.pendingSubstitution, {});
  return r.ok ? { done: true, notice: tp("Substitution accepted on {1}.", row.label) } : { done: false, msg: r.text, stale: r.stale, reload: r.landed > 0 };
}

async function saveSupplier(env: SaveEnv): Promise<Outcome> {
  const { exec, ui } = env;
  if (!exec) return noRow();
  const sup = ui.f.sup ?? "";
  if (!sup) return fail({ sup: t("Choose a supplier.") });
  if (sup === exec.effectiveSupplierId) return fail({ sup: t("This is the supplier already on the order.") });
  const body = { supplierId: sup, expectedSettingId: exec.settingId };
  const r = await writeSetting(env.f, exec.id, { idempotencyKey: keyFor(env.keys, "sup:" + exec.id, body), ...body });
  if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale };
  return { done: true, notice: t("Supplier changed.") };
}

async function addSupplier(env: SaveEnv): Promise<Outcome> {
  const { ui } = env;
  const name = (ui.f.sname ?? "").trim();
  if (!name) return fail({ sname: t("Enter the supplier’s name.") });
  if (env.body.suppliers.some((s) => s.name.toLowerCase() === name.toLowerCase())) return fail({ sname: t("A supplier with this name exists.") });
  const phone = (ui.f.phone ?? "").trim();
  const note = (ui.f.note ?? "").trim();
  const body = { name, kind: ui.f.kind || "other", ...(phone ? { phone } : {}), ...(note ? { note } : {}) };
  const r = await writeSupplier(env.f, { idempotencyKey: keyFor(env.keys, "supplier", body), ...body });
  if (!r.ok) return { done: false, msg: refusal(r).text };
  return { done: true, notice: tp("Supplier added: {1}.", name) };
}

/** Pickup or delivery, chosen at once (the order was made undecided; the server refuses it otherwise). */
export async function chooseFulfilment(env: SaveEnv, q: Extract<Quick, { kind: "fulfil" }>): Promise<Outcome> {
  const { exec } = env;
  if (!exec || exec.effectiveFulfilment === q.value) return { done: false };
  const body = { fulfilment: q.value, expectedSettingId: exec.settingId };
  const r = await writeSetting(env.f, exec.id, { idempotencyKey: keyFor(env.keys, "ful:" + exec.id, body), ...body });
  if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale };
  return { done: true, notice: q.value === "pickup" ? t("Set to pickup.") : q.value === "delivery" ? t("Set to delivery.") : t("Set to not decided.") };
}

/** The receipt photo (Order and deliveries): filed at once as a job document of kind receipt, Owner and Admin only (the route refuses anyone else, so none is sent). */
export async function saveReceiptPhoto(env: SaveEnv, file: PickedFile): Promise<Outcome> {
  if (env.noConfirmFile) return { done: false, msg: t("Only the Owner or an Admin attaches a receipt file.") };
  const problem = fileProblem(file);
  if (problem) return { done: false, msg: problem };
  const sig = `receipt:${file.name}:${file.size}`;
  const up = await uploadDeliveryPhoto(env.f, env.jobId, file, keyFor(env.keys, "file:" + sig, { sig }), "receipt");
  if (!up.ok) return { done: false, msg: refusal(up).text };
  return { done: true, notice: t("Receipt stored as a job document.") };
}

/** Receipt totals (PG-RCPT): subtotal, tax (zero allowed), total (the subtotal plus the tax) and an optional rebate expected, on the execution order. */
async function saveReceipt(env: SaveEnv): Promise<Outcome> {
  const { exec, ui } = env;
  if (!exec) return noRow();
  const f = ui.f;
  const err: Record<string, string> = {};
  const sub = amountText(f.sub ?? "", false);
  const tax = amountText(f.tax ?? "", true);
  const total = amountText(f.total ?? "", false);
  const rebate = amountText(f.rebate ?? "", true);
  if (!sub.ok) err.sub = sub.err;
  else if (sub.value === null) err.sub = t("Enter the subtotal.");
  if (!tax.ok) err.tax = tax.err;
  else if (tax.value === null) err.tax = t("Enter the tax, 0.00 if there is none.");
  if (!total.ok) err.total = total.err;
  else if (total.value === null) err.total = t("Enter the total.");
  if (!rebate.ok) err.rebate = rebate.err;
  if (Object.keys(err).length === 0 && sub.ok && tax.ok && total.ok && !receiptTotalsAgree(dollars(sub.value!), dollars(tax.value!), dollars(total.value!))) err.total = t("The total is not the subtotal plus tax.");
  if (Object.keys(err).length || !sub.ok || !tax.ok || !total.ok || !rebate.ok) return fail(err);
  const input = { subtotal: sub.value!, tax: tax.value!, total: total.value!, rebate: rebate.value, occurredOn: env.today };
  const key = keyFor(env.keys, "rcpt:" + exec.id, input);
  const r = await writeReceipt(env.f, exec.id, receiptBody({ key, ...input }));
  if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale };
  return { done: true, notice: tp("Receipt totals saved: {1}", centsText(dollars(input.total))) };
}

/** A supplier invoice, credit or payment (PG-COST). A credit names its invoice and goes to that invoice's order. */
async function saveCost(env: SaveEnv): Promise<Outcome> {
  const { exec, ui } = env;
  if (!exec) return noRow();
  const f = ui.f;
  const mode = f.cmode === "credit" ? "credit" : f.cmode === "payment" ? "payment" : "invoice";
  const err: Record<string, string> = {};
  const amount = amountText(f.amount ?? "", false);
  if (!amount.ok) err.amount = amount.err;
  else if (amount.value === null) err.amount = t("Enter the amount.");
  const typedDay = (f.day ?? "").trim();
  const day = typedDay ? parseDay(typedDay, env.today) : env.today;
  if (day === null) err.day = t("Enter the day, like Dec 18.");
  // The server keeps no reference or note on a supplier cost yet (open item): typed text is not silently dropped.
  if ((f.ref ?? "").trim()) err.ref = t("A reference is not kept yet. Clear this field to save.");
  if (mode === "credit" && (f.note ?? "").trim()) err.note = t("A note is not kept yet. Clear this field to save.");
  let orderId = exec.id;
  let invoiceId: string | null = null;
  if (mode === "credit") {
    const inv = invoicesOf(env.m.orders).find((i) => i.id === f.inv);
    if (!inv) err.inv = t("Choose the invoice this credit is for.");
    else {
      orderId = inv.orderId;
      invoiceId = inv.id;
      if (amount.ok && amount.value !== null && dollars(amount.value) > creditRoom(inv.amount, inv.credited)) err.amount = tp("A credit cannot be more than what is left on its invoice: {1}.", centsText(creditRoom(inv.amount, inv.credited)));
    }
  }
  if (Object.keys(err).length || !amount.ok || amount.value === null || day === null) return fail(err);
  const kind = mode === "credit" ? "supplier_credit" : mode === "payment" ? "supplier_payment" : "supplier_invoice";
  const input = { kind, amount: amount.value, occurredOn: day, invoiceId } as const;
  const key = keyFor(env.keys, `cost:${orderId}:${mode}`, input);
  const r = await writeSupplierCost(env.f, orderId, supplierCostBody({ key, ...input }));
  if (!r.ok) return { done: false, msg: refusal(r).text, stale: refusal(r).stale };
  const word = mode === "credit" ? t("Supplier credit") : mode === "payment" ? t("Supplier payment") : t("Supplier invoice");
  return { done: true, notice: tp("{1} recorded: {2}. Supplier costs never change the customer’s contract, invoices or payments.", word, centsText(dollars(amount.value))) };
}
