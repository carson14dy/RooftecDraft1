import { lineFulfilment, type MaterialEventInput } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import {
  allocate, confirmBody, dayBody, keyFor, type KeyBook, moveBody, parseDay, placeOrder, placeTotal, priceText, scheduleBody, togetherBodies, warningsOf, withAcknowledgement,
} from "../../app/pages/project/materials/actions";
import { modelOf, NO_UI, type UiState } from "../../app/pages/project/materials/bag";
import type { EventView, Figures, LineView, MaterialsBody, OrderView, ScheduleEntry } from "../../app/pages/project/materials/data";
import { acceptSubstitution, chooseFulfilment, saveSheet, type SaveEnv } from "../../app/pages/project/materials/save";

// A35a P3: what the page sends. The bodies are read against the server's own routes (server/materials.ts, server/production.ts); the writes run
// against a fake fetch that records each request. Synthetic data only.
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const TODAY = "2026-12-10";

describe("typed days and prices", () => {
  it("reads a day as YYYY-MM-DD, or says it is no day", () => {
    expect(parseDay("2026-12-18", TODAY)).toBe("2026-12-18");
    expect(parseDay("Dec 18", TODAY)).toBe("2026-12-18");
    expect(parseDay("Fri Dec 18", TODAY)).toBe("2026-12-18");
    expect(parseDay("December 18, 2027", TODAY)).toBe("2027-12-18");
    expect(parseDay("Jan 5", TODAY)).toBe("2027-01-05"); // long past this year: next year's
    expect(parseDay("Dec 1", TODAY)).toBe("2026-12-01"); // a little past stays past
    expect(parseDay("Feb 30", TODAY)).toBeNull();
    expect(parseDay("2026-13-01", TODAY)).toBeNull();
    expect(parseDay("soon", TODAY)).toBeNull();
    expect(parseDay("", TODAY)).toBeNull();
  });

  it("reads a price paid to the server's plain dollar text; an empty field is left out, never zero", () => {
    expect(priceText("")).toEqual({ ok: true, value: null });
    expect(priceText("   ")).toEqual({ ok: true, value: null });
    expect(priceText("$1,250.00")).toEqual({ ok: true, value: "1250.00" });
    expect(priceText("12.5")).toEqual({ ok: true, value: "12.5" });
    expect(priceText("007")).toEqual({ ok: true, value: "7" });
    for (const bad of ["0", "0.00", "abc", "9.400,00", "12.345", "-3", "1,2"]) expect(priceText(bad).ok, bad).toBe(false);
  });

  it("totals only what is known: a line with no price keeps the total unknown, in cents with no float", () => {
    expect(placeTotal([{ units: 20n, price: "39.50" }, { units: 4n, price: "62" }])).toEqual({ total: 103800n, sofar: 103800n });
    expect(placeTotal([{ units: 20n, price: "39.50" }, { units: 4n, price: null }])).toEqual({ total: null, sofar: 79000n });
    expect(placeTotal([{ units: null, price: "39.50" }])).toEqual({ total: null, sofar: 0n });
    expect(placeTotal([])).toEqual({ total: null, sofar: 0n });
  });
});

describe("one key per intent", () => {
  it("keeps the key for the same values and mints a new one for changed values", () => {
    const book: KeyBook = new Map();
    let n = 0;
    const mint = () => `key-${++n}-0000`;
    expect(keyFor(book, "place", { a: 1 }, mint)).toBe("key-1-0000");
    expect(keyFor(book, "place", { a: 1 }, mint)).toBe("key-1-0000");
    expect(keyFor(book, "place", { a: 2 }, mint)).toBe("key-2-0000");
    expect(keyFor(book, "other", { a: 2 }, mint)).toBe("key-3-0000");
  });
});

describe("the schedule route's bodies (server/production.ts)", () => {
  const head = { id: id(70), startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative" as const, crewMemberId: id(71) };
  it("a first day has no head and no reason", () => {
    expect(dayBody("key-first-001", null, "2026-12-20")).toEqual({ idempotencyKey: "key-first-001", kind: "delivery", expectedHeadEntryId: null, startsOn: "2026-12-20", endsOn: "2026-12-20", status: "tentative", crewMemberId: null });
  });
  it("Move delivery after a failed first day is a first entry again: head null, no reason", () => {
    const b = moveBody("key-move-0001", null, "2026-12-21", "weather");
    expect(b.expectedHeadEntryId).toBeNull();
    expect(b).not.toHaveProperty("rescheduleReason");
  });
  it("Confirm echoes the head's dates and crew, is confirmed with how, names the file, and carries no reason", () => {
    const b = confirmBody("key-conf-0001", head, "By phone with the yard", id(80));
    expect(b).toEqual({ idempotencyKey: "key-conf-0001", kind: "delivery", expectedHeadEntryId: id(70), startsOn: "2026-12-18", endsOn: "2026-12-18", status: "confirmed", crewMemberId: id(71), confirmationNote: "By phone with the yard", confirmationDocumentId: id(80) });
    expect(confirmBody("key-conf-0002", head, "Note", null)).not.toHaveProperty("confirmationDocumentId");
  });
  it("a move names its reason and the head, is tentative, and keeps the span", () => {
    const b = moveBody("key-move-0002", { ...head, endsOn: "2026-12-19" }, "2026-12-22", "weather");
    expect(b).toMatchObject({ expectedHeadEntryId: id(70), startsOn: "2026-12-22", endsOn: "2026-12-23", status: "tentative", rescheduleReason: "weather" });
    expect(b).not.toHaveProperty("confirmationNote");
  });
  it("together: the install moves by the same days, both name one move group, install first", () => {
    const [inst, del] = togetherBodies({ keyDelivery: "key-del-00001", keyInstall: "key-ins-00001", delivery: head, install: { id: id(72), startsOn: "2026-12-20", endsOn: "2026-12-21", status: "confirmed", crewMemberId: id(71) }, day: "2026-12-22", reason: "crew", group: id(90) });
    expect(inst).toMatchObject({ kind: "install", startsOn: "2026-12-24", endsOn: "2026-12-25", rescheduleReason: "crew", moveGroup: id(90), expectedHeadEntryId: id(72) });
    expect(del).toMatchObject({ kind: "delivery", startsOn: "2026-12-22", endsOn: "2026-12-22", rescheduleReason: "crew", moveGroup: id(90) });
  });
  it("the same dates are no move, so no reason goes", () => {
    expect(scheduleBody({ key: "key-same-0001", kind: "delivery", head, startsOn: head.startsOn, endsOn: head.endsOn, status: "tentative", reason: "weather" })).not.toHaveProperty("rescheduleReason");
  });
});

// ---------- a job on the fake server ----------

const fig = (f: ReturnType<typeof lineFulfilment> & { ok: true }): Figures => Object.fromEntries(Object.entries(f.fulfilment).map(([k, v]) => [k, v.toString()])) as unknown as Figures;
let seq = 0;
const ev = (lineId: string, kind: EventView["kind"], units: number): EventView => ({ id: id(900 + ++seq), lineId, kind, units: String(units), occurredOn: "2026-12-02", receivedAs: null, note: null, jobDocumentId: null });
function line(n: number, label: string, ordered: number | null, events: EventView[] = [], reorderOf: string | null = null, reordered = 0): LineView {
  const lid = id(n);
  const f = ordered === null ? null : lineFulfilment(BigInt(ordered), events.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), BigInt(reordered));
  return {
    id: lid, lineKey: label, label, sku: null, unit: "bundle", ordered: ordered === null ? null : String(ordered), quantityUnknownReason: ordered === null ? "waste not entered" : null, reorderOfLineId: reorderOf,
    fulfilment: f && f.ok ? { known: true, value: fig(f) } : { known: false, reason: "x" }, events: events.map((e) => ({ ...e, lineId: lid })),
  };
}
const order = (n: number, source: OrderView["source"], lines: LineView[], o: Partial<OrderView> = {}): OrderView => ({
  id: id(n), agreementId: id(7), source, fulfilment: "undecided", supplierId: null, effectiveSupplierId: null, effectiveFulfilment: "undecided", settingId: null, complete: false, contractVersionId: id(8), changeVersionId: null, warnings: [],
  createdAt: "2026-12-01T16:00:00.000Z", lines, ready: { known: false, reason: "x" }, ...o,
});
const SUP = { id: id(50), name: "Test Supply Yard", kind: "local", storeRef: null, phone: null, email: null, addressLine: null, note: null, active: true };
const entry = (o: Partial<ScheduleEntry> = {}): ScheduleEntry => ({ id: id(70), kind: "delivery", startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative", rescheduleReason: null, confirmationNote: null, confirmationDocumentId: null, crewMemberId: null, ...o });

type Call = { method: string; path: string; body: any; headers: Record<string, string> };
function fake(answer: (c: Call) => { status: number; body?: unknown } | "offline" = () => ({ status: 201, body: {} })) {
  const calls: Call[] = [];
  const f = (async (path: string, init: RequestInit) => {
    const raw = init.body;
    const call: Call = { method: String(init.method), path, body: typeof raw === "string" ? JSON.parse(raw) : raw, headers: (init.headers ?? {}) as Record<string, string> };
    calls.push(call);
    const a = answer(call);
    if (a === "offline") throw new TypeError("fetch failed");
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

function env(o: { orders: OrderView[]; ui?: Partial<UiState>; dv?: ScheduleEntry | null; head?: ScheduleEntry | null; f?: typeof fetch; files?: SaveEnv["files"]; keys?: KeyBook; filed?: Map<string, string> }): SaveEnv {
  const body: MaterialsBody = { orderGate: { allowed: true, releaseAt: "", reasons: [] }, orders: o.orders, suppliers: [SUP] };
  const m = modelOf(body);
  return { f: o.f ?? fake().f, jobId: id(99), today: TODAY, ui: { ...NO_UI, ...o.ui }, files: o.files ?? {}, keys: o.keys ?? new Map(), filed: o.filed ?? new Map(), m, body, exec: m.exec, dv: o.dv ?? null, head: o.head !== undefined ? o.head : (o.dv ?? null) };
}

describe("Place order: the purchase first, then the delivery day", () => {
  const draft = () => order(10, "execution_draft", [line(1, "Test shingle", 20), line(2, "Test cap", 4), line(3, "Test boot", null)]);
  const typed = { sup: SUP.id, mode: "delivery", date: "Dec 18", ref: "R-77", ["pp:" + id(1)]: "39.50", ["pp:" + id(2)]: "" };

  it("sends the purchase with the supplier, the mode, the head it read and only the known lines, a typed price as plain dollars and an empty one not at all", async () => {
    const { f, calls } = fake();
    const o = await saveSheet(env({ orders: [draft()], f, ui: { sheet: "place", f: typed } }));
    expect(o).toEqual({ done: true, notice: "Purchase recorded." });
    expect(calls.map((c) => [c.method, c.path])).toEqual([["POST", `/api/material-orders/${id(10)}/purchase`], ["POST", `/api/projects/${id(99)}/schedule-entries`]]);
    expect(calls[0]!.body).toMatchObject({ occurredOn: TODAY, reference: "R-77", supplierId: SUP.id, fulfilment: "delivery", expectedSettingId: null, lines: [{ lineId: id(1), paidUnitPrice: "39.50" }, { lineId: id(2) }] });
    expect(calls[0]!.body.lines[1]).not.toHaveProperty("paidUnitPrice");
    expect(calls[0]!.body.lines).toHaveLength(2); // the unknown-quantity line is left out
    expect(calls[1]!.body).toMatchObject({ kind: "delivery", expectedHeadEntryId: null, startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative" });
    expect(calls[1]!.body).not.toHaveProperty("rescheduleReason");
  });

  it("when the day fails the purchase stands and the page says so, with the server's reason", async () => {
    const { f, calls } = fake((c) => (c.path.includes("schedule-entries") ? { status: 409, body: { error: "schedule_moved", message: "x" } } : { status: 201, body: {} }));
    const o = await saveSheet(env({ orders: [draft()], f, ui: { sheet: "place", f: typed } }));
    expect(o).toEqual({ done: true, offerMove: true, notice: "Purchase recorded. The delivery day was not saved: The delivery day changed since you opened this. Nothing was saved." });
    expect(calls).toHaveLength(2);
  });

  it("a refused purchase writes no day, keeps the sheet and names the hold or the stale order", async () => {
    const held = fake(() => ({ status: 409, body: { error: "order_hold", message: "held" } }));
    expect(await saveSheet(env({ orders: [draft()], f: held.f, ui: { sheet: "place", f: typed } }))).toEqual({ done: false, msg: "Orders are still held. Nothing was recorded.", stale: false });
    expect(held.calls).toHaveLength(1);
    const stale = fake(() => ({ status: 409, body: { error: "stale_revision", message: "x" } }));
    expect(await saveSheet(env({ orders: [draft()], f: stale.f, ui: { sheet: "place", f: typed } }))).toMatchObject({ done: false, stale: true });
  });

  it("checks the typed values first and writes nothing: supplier, mode, a real day, the reference, each price, a price on a line with no known quantity", async () => {
    const { f, calls } = fake();
    const o = await saveSheet(env({ orders: [draft()], f, ui: { sheet: "place", f: { ["pp:" + id(1)]: "abc", ["pp:" + id(3)]: "5", date: "2026-12-01" } } }));
    expect(o).toMatchObject({ done: false, err: { sup: "Choose the supplier.", mode: "Choose pickup or delivery.", date: "Pick today or a later day.", ref: "Enter the store’s order reference.", ["pp:" + id(1)]: "Enter an amount like 12.50.", ["pp:" + id(3)]: "The quantity is unknown, so nothing is placed on this line." } });
    expect(calls).toEqual([]);
  });

  it("a retry with the same values uses the same keys, a changed price a new purchase key", async () => {
    const keys: KeyBook = new Map();
    const a = fake(() => "offline");
    expect(await saveSheet(env({ orders: [draft()], f: a.f, keys, ui: { sheet: "place", f: typed } }))).toMatchObject({ done: false, msg: "Nothing was saved. There is no connection." });
    const b = fake();
    await saveSheet(env({ orders: [draft()], f: b.f, keys, ui: { sheet: "place", f: typed } }));
    expect(b.calls[0]!.body.idempotencyKey).toBe(a.calls[0]!.body.idempotencyKey);
    const c = fake();
    await saveSheet(env({ orders: [draft()], f: c.f, keys, ui: { sheet: "place", f: { ...typed, ["pp:" + id(1)]: "40" } } }));
    expect(c.calls[0]!.body.idempotencyKey).not.toBe(a.calls[0]!.body.idempotencyKey);
  });

  it("names the supplier's change only when the person chose it, and never sends a fulfilment the order cannot take", async () => {
    const { f, calls } = fake();
    await saveSheet(env({ orders: [draft()], f, ui: { sheet: "place", f: { ...typed, mode: "pickup" } } }));
    expect(calls[0]!.body.fulfilment).toBe("pickup");
  });
});

describe("Confirm delivery and Move delivery", () => {
  const placed = () => order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)])], { fulfilment: "delivery", effectiveFulfilment: "delivery" });

  it("files the chosen file as a delivery photo, then confirms with its id", async () => {
    const file = { name: "slip.pdf", type: "application/pdf", size: 12, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.4 x").buffer as ArrayBuffer };
    const { f, calls } = fake((c) => (c.path.includes("job-documents") ? { status: 201, body: { document: { id: id(80) } } } : { status: 201, body: {} }));
    const o = await saveSheet(env({ orders: [placed()], dv: entry({ crewMemberId: id(71) }), f, files: { confirm: file }, ui: { sheet: "conf", f: { note: "Called the yard" } } }));
    expect(o).toEqual({ done: true, notice: "Delivery confirmed." });
    expect(calls[0]!.path).toBe(`/api/projects/${id(99)}/job-documents`);
    expect(calls[0]!.headers).toMatchObject({ "x-rooftec-kind": "delivery_photo", "content-type": "application/pdf", "x-rooftec-file-name": "slip.pdf" });
    expect(calls[1]!.body).toMatchObject({ kind: "delivery", status: "confirmed", expectedHeadEntryId: id(70), confirmationNote: "Called the yard", confirmationDocumentId: id(80), crewMemberId: id(71) });
  });

  it("A35b: for the General contractor no file is filed and none is named, even when one was chosen: the route refuses him delivery photos (403), so Confirm goes without it", async () => {
    const file = { name: "slip.pdf", type: "application/pdf", size: 12, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.4 x").buffer as ArrayBuffer };
    const { f, calls } = fake();
    const o = await saveSheet({ ...env({ orders: [placed()], dv: entry({ crewMemberId: id(71) }), f, files: { confirm: file }, ui: { sheet: "conf", f: { note: "Called the yard" } } }), noConfirmFile: true });
    expect(o).toEqual({ done: true, notice: "Delivery confirmed." });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe(`/api/projects/${id(99)}/schedule-entries`);
    expect(calls[0]!.body).toMatchObject({ kind: "delivery", status: "confirmed", confirmationNote: "Called the yard" });
    expect(calls[0]!.body).not.toHaveProperty("confirmationDocumentId");
  });

  it("A35b: a file the General contractor picks is refused with the sheet's own words, on Confirm and on Record delivery; nobody else is refused", async () => {
    const { fileRefusal } = await import("../../app/pages/project/materials/actions");
    expect(fileRefusal("general_contractor", "confirm")).toBe("Only the Owner or an Admin attaches this file. Confirm without it.");
    expect(fileRefusal("general_contractor", "drop")).toBe("Only the Owner or an Admin attaches a photo. Record the delivery without it.");
    for (const r of ["owner_admin", "project_manager", "estimator", "crew"]) for (const slot of ["confirm", "drop", "photo"] as const) expect(fileRefusal(r, slot), r + slot).toBe("");
    expect(fileRefusal("general_contractor", "photo")).toBe("Only the Owner or an Admin attaches a photo. Record it without one.");
  });

  it("does not file the file twice when the confirm is refused and tried again", async () => {
    const file = { name: "slip.pdf", type: "application/pdf", size: 12, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.4 x").buffer as ArrayBuffer };
    const filed = new Map<string, string>();
    const keys: KeyBook = new Map();
    let refuse = true;
    const { f, calls } = fake((c) => (c.path.includes("job-documents") ? { status: 201, body: { document: { id: id(80) } } } : refuse ? { status: 409, body: { error: "schedule_moved", message: "x" } } : { status: 201, body: {} }));
    const e = () => env({ orders: [placed()], dv: entry(), f, files: { confirm: file }, filed, keys, ui: { sheet: "conf", f: { note: "Called the yard" } } });
    expect(await saveSheet(e())).toMatchObject({ done: false, stale: true });
    refuse = false;
    expect(await saveSheet(e())).toMatchObject({ done: true });
    expect(calls.filter((c) => c.path.includes("job-documents"))).toHaveLength(1);
  });

  it("asks who confirmed it and how, before anything is sent", async () => {
    const { f, calls } = fake();
    expect(await saveSheet(env({ orders: [placed()], dv: entry(), f, ui: { sheet: "conf", f: { note: "  " } } }))).toMatchObject({ done: false, err: { note: "Say who confirmed it and how." } });
    expect(calls).toEqual([]);
  });

  it("moves the day with its reason and a day after today; with no day yet it is the first entry and needs no reason", async () => {
    const a = fake();
    expect(await saveSheet(env({ orders: [placed()], dv: entry(), f: a.f, ui: { sheet: "move", f: { date: "Dec 22", reason: "weather" } } }))).toEqual({ done: true, notice: "Delivery moved. A move clears the confirmation." });
    expect(a.calls[0]!.body).toMatchObject({ expectedHeadEntryId: id(70), startsOn: "2026-12-22", rescheduleReason: "weather", status: "tentative" });
    const b = fake();
    expect(await saveSheet(env({ orders: [placed()], dv: null, f: b.f, ui: { sheet: "move", f: { date: "Dec 22" } } }))).toEqual({ done: true, notice: "Delivery day saved." });
    expect(b.calls[0]!.body).toMatchObject({ expectedHeadEntryId: null });
    expect(b.calls[0]!.body).not.toHaveProperty("rescheduleReason");
    expect(await saveSheet(env({ orders: [placed()], dv: entry(), ui: { sheet: "move", f: { date: "Dec 10", reason: "weather" } } }))).toMatchObject({ done: false, err: { date: "Pick a day after today." } });
    expect(await saveSheet(env({ orders: [placed()], dv: entry(), ui: { sheet: "move", f: { date: "Dec 22" } } }))).toMatchObject({ done: false, err: { reason: "Choose a reason." } });
  });
});

describe("Record delivery and the line events", () => {
  const shingle = () => line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)]);
  const placed = (lines = [shingle(), line(2, "Test cap", 4, [ev(id(2), "purchase", 4)])]) => order(10, "execution_draft", lines, { fulfilment: "undecided", effectiveFulfilment: "delivery" });

  it("records what came per line as delivered events, today, one key per line, no receivedAs", async () => {
    const { f, calls } = fake();
    const o = await saveSheet(env({ orders: [placed()], f, ui: { sheet: "rec", f: { ["q:" + id(1)]: "6", ["q:" + id(2)]: "0", note: "Left at the gate" } } }));
    expect(o).toEqual({ done: true, notice: "Delivery recorded." });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ path: `/api/material-order-lines/${id(1)}/events`, body: { kind: "delivered", units: "6", occurredOn: TODAY, note: "Left at the gate" } });
    expect(calls[0]!.body).not.toHaveProperty("receivedAs");
    expect(calls[0]!.body.idempotencyKey.length).toBeGreaterThanOrEqual(8);
  });

  it("starts each line at what is open, sends more than that (the server warns), and wants at least one unit", async () => {
    const a = fake();
    await saveSheet(env({ orders: [placed()], f: a.f, ui: { sheet: "rec" } }));
    expect(a.calls.map((c) => c.body.units)).toEqual(["10", "4"]);
    // Gates 3: a count past what is open is not refused here; the server answers 409 acknowledge_required and the page asks.
    const past = fake();
    expect(await saveSheet(env({ orders: [placed()], f: past.f, ui: { sheet: "rec", f: { ["q:" + id(1)]: "11" } } }))).toMatchObject({ done: true });
    expect(past.calls.map((c) => c.body.units)).toEqual(["11", "4"]);
    expect(await saveSheet(env({ orders: [placed()], ui: { sheet: "rec", f: { ["q:" + id(1)]: "0", ["q:" + id(2)]: "0" } } }))).toMatchObject({ done: false, msg: "Enter what came on at least one line." });
  });

  it("says how many lines landed when one is refused, and asks the page to read again", async () => {
    const { f } = fake((c) => (c.path.includes(id(2)) ? { status: 409, body: { error: "over_fulfilled", message: "Too many." } } : { status: 201, body: {} }));
    expect(await saveSheet(env({ orders: [placed()], f, ui: { sheet: "rec" } }))).toEqual({ done: false, msg: "1 of 2 lines were recorded. Too many.", stale: false, reload: true });
  });

  it("splits units over a folded row by what each line can take, root first", () => {
    const root = line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "shorted", 4)], null, 4);
    const re = line(2, "Test shingle", 4, [ev(id(2), "purchase", 4)], id(1));
    expect(allocate([root, re], 8n, (f) => f.outstanding)).toEqual([{ lineId: id(1), units: 6n }, { lineId: id(2), units: 2n }]);
    // past what the lines can take: the rest goes on the first line, and the server warns
    expect(allocate([root, re], 11n, (f) => f.outstanding)).toEqual([{ lineId: id(1), units: 7n }, { lineId: id(2), units: 4n }]);
    expect(allocate([line(3, "x", null)], 1n, (f) => f.outstanding)).toBeNull();
    expect(allocate([root, line(3, "x", null)], 1n, (f) => f.outstanding)).toEqual([{ lineId: id(1), units: 1n }]);
  });

  it("A35b: for the General contractor a wrong delivery needs no photo and sends no file: it is recorded without one", async () => {
    const bought = () => placed([line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 2)])]);
    const file = { name: "what-came.jpg", type: "image/jpeg", size: 12, arrayBuffer: async () => new TextEncoder().encode("jpeg").buffer as ArrayBuffer };
    const { f, calls } = fake();
    const base = env({ orders: [bought()], f, files: { photo: file }, ui: { sheet: "act", mode: "wrong", actRow: id(1), f: { units: "2", what: "Wrong color" } } });
    expect(await saveSheet({ ...base, noConfirmFile: true })).toMatchObject({ done: true });
    expect(calls.every((c) => !c.path.includes("job-documents"))).toBe(true);
    expect(calls[0]).toMatchObject({ path: `/api/material-order-lines/${id(1)}/events`, body: { kind: "delivered_wrong", units: "2" } });
    expect(calls[0]!.body).not.toHaveProperty("jobDocumentId");
    // with no file chosen he is not asked for one either; the Owner still is
    const none = env({ orders: [bought()], f: fake().f, ui: { sheet: "act", mode: "wrong", actRow: id(1), f: { units: "2", what: "Wrong color" } } });
    expect(await saveSheet({ ...none, noConfirmFile: true })).toMatchObject({ done: true });
    expect(await saveSheet(none)).toMatchObject({ done: false, err: { photo: "Add a photo of what came." } });
  });

  it("delivered wrong needs what was wrong and a photo; short and cancelled use the engine's kinds; reorder posts to the reorder route", async () => {
    const bought = () => placed([line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 2), ev(id(1), "shorted", 3)])]);
    expect(await saveSheet(env({ orders: [bought()], ui: { sheet: "act", mode: "wrong", actRow: id(1), f: { units: "2" } } }))).toMatchObject({ done: false, err: { what: "Say what was wrong.", photo: "Add a photo of what came." } });
    const s = fake();
    await saveSheet(env({ orders: [bought()], f: s.f, ui: { sheet: "act", mode: "short", actRow: id(1), f: { units: "2", note: "Back-ordered" } } }));
    expect(s.calls[0]).toMatchObject({ path: `/api/material-order-lines/${id(1)}/events`, body: { kind: "shorted", units: "2", note: "Back-ordered" } });
    const c = fake();
    await saveSheet(env({ orders: [bought()], f: c.f, ui: { sheet: "act", mode: "cancel", actRow: id(1), f: { units: "1" } } }));
    expect(c.calls[0]!.body.kind).toBe("cancelled_by_supplier");
    const r = fake();
    expect(await saveSheet(env({ orders: [bought()], f: r.f, ui: { sheet: "act", mode: "reorder", actRow: id(1), f: { units: "3" } } }))).toMatchObject({ done: true });
    expect(r.calls[0]).toMatchObject({ path: `/api/material-order-lines/${id(1)}/reorder`, body: { units: "3" } });
    // Gates 3: more than the line's room is sent, not refused; the server warns and the page asks for the Acknowledge.
    const more = fake();
    expect(await saveSheet(env({ orders: [bought()], f: more.f, ui: { sheet: "act", mode: "reorder", actRow: id(1), f: { units: "4" } } }))).toMatchObject({ done: true });
    expect(more.calls[0]).toMatchObject({ path: `/api/material-order-lines/${id(1)}/reorder`, body: { units: "4" } });
    const six = fake();
    expect(await saveSheet(env({ orders: [bought()], f: six.f, ui: { sheet: "act", mode: "short", actRow: id(1), f: { units: "6" } } }))).toMatchObject({ done: true });
    expect(six.calls[0]).toMatchObject({ body: { kind: "shorted", units: "6" } });
  });

  it("accepts a substitution at once and refuses one only with a reason", async () => {
    const wrong = () => placed([line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 5), ev(id(1), "delivered_wrong", 2)])]);
    const a = fake();
    expect(await acceptSubstitution(env({ orders: [wrong()], f: a.f }), id(1))).toEqual({ done: true, notice: "Substitution accepted on Test shingle." });
    expect(a.calls[0]!.body).toMatchObject({ kind: "substitution_accepted", units: "2" });
    expect(await saveSheet(env({ orders: [wrong()], ui: { sheet: "act", mode: "refuse", actRow: id(1), f: { units: "2" } } }))).toMatchObject({ done: false, err: { note: "Say why it is refused." } });
    const r = fake();
    await saveSheet(env({ orders: [wrong()], f: r.f, ui: { sheet: "act", mode: "refuse", actRow: id(1), f: { units: "2", note: "Wrong color" } } }));
    expect(r.calls[0]!.body).toMatchObject({ kind: "substitution_refused", units: "2", note: "Wrong color" });
  });
});

describe("the supplier and pickup or delivery", () => {
  const o = () => order(10, "execution_draft", [line(1, "Test shingle", 10)], { settingId: id(60), effectiveSupplierId: SUP.id });

  it("changes the supplier with the setting id it read, refuses the same supplier, and says a stale head", async () => {
    const { f, calls } = fake();
    expect(await saveSheet(env({ orders: [o()], f, ui: { sheet: "sup", f: { sup: id(51) } } }))).toEqual({ done: true, notice: "Supplier changed." });
    expect(calls[0]).toMatchObject({ path: `/api/material-orders/${id(10)}/settings`, body: { supplierId: id(51), expectedSettingId: id(60) } });
    expect(await saveSheet(env({ orders: [o()], ui: { sheet: "sup", f: { sup: SUP.id } } }))).toMatchObject({ done: false, err: { sup: "This is the supplier already on the order." } });
    const stale = fake(() => ({ status: 409, body: { error: "stale_revision", message: "x" } }));
    expect(await saveSheet(env({ orders: [o()], f: stale.f, ui: { sheet: "sup", f: { sup: id(51) } } }))).toMatchObject({ done: false, stale: true, msg: "The supplier or pickup or delivery of this order changed since you opened it. Nothing was saved." });
  });

  it("adds a supplier with the kind and the typed phone and note, and refuses a name that exists", async () => {
    const { f, calls } = fake();
    expect(await saveSheet(env({ orders: [o()], f, ui: { sheet: "supadd", f: { sname: "New Yard", kind: "local", phone: "605-555-0100" } } }))).toEqual({ done: true, notice: "Supplier added: New Yard." });
    expect(calls[0]).toMatchObject({ path: "/api/suppliers", body: { name: "New Yard", kind: "local", phone: "605-555-0100" } });
    expect(calls[0]!.body).not.toHaveProperty("note");
    expect(await saveSheet(env({ orders: [o()], ui: { sheet: "supadd", f: { sname: "test supply yard" } } }))).toMatchObject({ done: false, err: { sname: "A supplier with this name exists." } });
    expect(await saveSheet(env({ orders: [o()], ui: { sheet: "supadd", f: { sname: " " } } }))).toMatchObject({ done: false, err: { sname: "Enter the supplier’s name." } });
  });

  it("sets pickup or delivery with the head it read, and passes a warning on a complete order to the page", async () => {
    const { f, calls } = fake();
    expect(await chooseFulfilment(env({ orders: [o()], f }), { kind: "fulfil", value: "pickup" })).toEqual({ done: true, notice: "Set to pickup." });
    expect(calls[0]!.body).toMatchObject({ fulfilment: "pickup", expectedSettingId: id(60) });
    // Gates 3: a complete or decided order is not refused; the server answers a warning, and its sentence is what the page says until it is acknowledged.
    const done = fake(() => ({ status: 409, body: { error: "acknowledge_required", message: "Everything on this order is delivered, and its supplier or pick-up or delivery is being changed." } }));
    expect(await chooseFulfilment(env({ orders: [o()], f: done.f }), { kind: "fulfil", value: "delivery" })).toMatchObject({ done: false, msg: "Everything on this order is delivered, and its supplier or pick-up or delivery is being changed." });
    expect(await chooseFulfilment(env({ orders: [order(10, "execution_draft", [line(1, "x", 1)], { effectiveFulfilment: "pickup" })] }), { kind: "fulfil", value: "pickup" })).toEqual({ done: false });
  });

  it("runs placeOrder with no day when none is typed", async () => {
    const { f, calls } = fake();
    const r = await placeOrder(f, { orderId: id(10), jobId: id(99) }, { key: "key-place-001", dayKey: "key-day-00001", today: TODAY, reference: "R", supplierId: null, fulfilment: null, expectedSettingId: null, lines: [{ lineId: id(1), price: null }], day: "", head: null });
    expect(r).toEqual({ ok: true, day: "none" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).not.toHaveProperty("supplierId");
  });
});

describe("a cancelled delivery head is still the head every write names (the server answers schedule_moved otherwise)", () => {
  const placedOrder = () => order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)])], { fulfilment: "delivery", effectiveFulfilment: "delivery" });
  const cancelled = entry({ status: "cancelled", crewMemberId: id(71) });

  it("Place order writes the day only as a first entry: a cancelled head, or another day on a live head, is left to Move delivery (which asks for the reason); the same day needs no write", async () => {
    const draft = () => order(10, "execution_draft", [line(1, "Test shingle", 20)]);
    const sheet = { sheet: "place" as const, f: { sup: SUP.id, mode: "delivery", date: "Dec 18", ref: "R-1" } };
    const c = fake();
    expect(await saveSheet(env({ orders: [draft()], head: cancelled, f: c.f, ui: sheet }))).toMatchObject({ done: true, offerMove: true, notice: "Purchase recorded. The delivery day was not saved: The delivery day was cancelled. Use Move delivery to set a new one, with its reason." });
    expect(c.calls).toHaveLength(1); // the purchase only
    const other = fake();
    expect(await saveSheet(env({ orders: [draft()], head: entry({ startsOn: "2026-12-20", endsOn: "2026-12-20" }), f: other.f, ui: sheet }))).toMatchObject({ done: true, offerMove: true, notice: "Purchase recorded. The delivery day was not saved: The delivery day 2026-12-20 is already saved. Use Move delivery to change it." });
    expect(other.calls).toHaveLength(1);
    const same = fake();
    expect(await saveSheet(env({ orders: [draft()], head: entry(), f: same.f, ui: sheet }))).toEqual({ done: true, notice: "Purchase recorded." });
    expect(same.calls).toHaveLength(1);
  });

  it("Move delivery names the cancelled head, and asks for the reason a return of a cancelled entry needs", async () => {
    expect(await saveSheet(env({ orders: [placedOrder()], dv: null, head: cancelled, ui: { sheet: "move", f: { date: "Dec 22" } } }))).toMatchObject({ done: false, err: { reason: "Choose a reason." } });
    const { f, calls } = fake();
    expect(await saveSheet(env({ orders: [placedOrder()], dv: null, head: cancelled, f, ui: { sheet: "move", f: { date: "Dec 22", reason: "weather" } } }))).toMatchObject({ done: true });
    expect(calls[0]!.body).toMatchObject({ expectedHeadEntryId: id(70), rescheduleReason: "weather", status: "tentative" });
  });

  it("the same dates on a cancelled head still carry a reason (scheduleBody)", () => {
    const b = scheduleBody({ key: "key-canc-0001", kind: "delivery", head: { id: id(70), startsOn: "2026-12-18", endsOn: "2026-12-18", status: "cancelled" }, startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative", reason: "weather" });
    expect(b).toMatchObject({ expectedHeadEntryId: id(70), rescheduleReason: "weather" });
  });
});

describe("a filed document follows its file only until the sheet is done", () => {
  it("reuses the document of the same file while the caller keeps the map, and files again once it is cleared", async () => {
    const file = { name: "slip.pdf", type: "application/pdf", size: 12, arrayBuffer: async () => new TextEncoder().encode("%PDF-1.4 x").buffer as ArrayBuffer };
    const filed = new Map<string, string>();
    const run = async () => {
      const { f, calls } = fake((c) => (c.path.includes("job-documents") ? { status: 201, body: { document: { id: id(80) } } } : { status: 201, body: {} }));
      await saveSheet(env({ orders: [order(10, "execution_draft", [line(1, "x", 5, [ev(id(1), "purchase", 5)])], { effectiveFulfilment: "delivery" })], dv: entry(), f, files: { confirm: file }, filed, ui: { sheet: "conf", f: { note: "n" } } }));
      return calls.filter((c) => c.path.includes("job-documents")).length;
    };
    expect(await run()).toBe(1);
    expect(await run()).toBe(0); // the map still holds it
    filed.clear(); // Materials.tsx does this when a write finishes and when a sheet closes
    expect(await run()).toBe(1);
  });
});

describe("warnings that never stop a write (Gates 3)", () => {
  it("adds the acknowledged fingerprints to the body of a warned write only, keeping the request's own key", () => {
    const init = { method: "POST", body: JSON.stringify({ idempotencyKey: "k-0001-abcd", units: "4" }) };
    const sent = withAcknowledgement(`/api/material-order-lines/${id(1)}/reorder`, init, ["f1", "f2"]);
    expect(JSON.parse(String(sent!.body))).toEqual({ idempotencyKey: "k-0001-abcd", units: "4", acknowledge: ["f1", "f2"] });
    expect(withAcknowledgement(`/api/material-order-lines/${id(1)}/reorder`, init, [])).toBe(init);
    // a write that has no warnings, and a file upload, are sent as they are
    expect(withAcknowledgement("/api/projects/p/schedule-entries", init, ["f1"])).toBe(init);
    const bytes = { method: "POST", body: new Uint8Array([1]) as unknown as BodyInit };
    expect(withAcknowledgement("/api/suppliers", bytes, ["f1"])).toBe(bytes);
    for (const path of [`/api/material-order-lines/${id(1)}/events`, `/api/material-orders/${id(9)}/settings`, `/api/material-orders/${id(9)}/purchase`, `/api/projects/${id(8)}/material-orders`, "/api/suppliers", `/api/suppliers/${id(7)}`]) {
      expect(JSON.parse(String(withAcknowledgement(path, init, ["f1"])!.body)).acknowledge, path).toEqual(["f1"]);
    }
  });

  it("reads the warnings of an acknowledge_required answer, and nothing else", () => {
    const w = [{ key: "materials.over_fulfilled", text: "More units.", values: {}, fingerprint: "f1", acknowledged: null }];
    expect(warningsOf(409, { error: "acknowledge_required", message: "More units.", warnings: w })).toEqual(w);
    expect(warningsOf(409, { error: "stale_revision" })).toBeNull();
    expect(warningsOf(400, { error: "acknowledge_required", warnings: w })).toBeNull();
  });

  it("resends the same intent under the same key with the fingerprint, and the write goes through", async () => {
    const book: KeyBook = new Map();
    const bodies: Array<Record<string, unknown>> = [];
    const send = (async (path: string, init?: RequestInit) => {
      const b = JSON.parse(String(init!.body)) as Record<string, unknown>;
      bodies.push(b);
      const ok = Array.isArray(b.acknowledge);
      return new Response(JSON.stringify(ok ? {} : { error: "acknowledge_required", message: "More units.", warnings: [{ key: "materials.over_fulfilled", text: "More units.", values: {}, fingerprint: "f1", acknowledged: null }] }), { status: ok ? 201 : 409 });
    }) as unknown as typeof fetch;
    const f = ((path: string, init?: RequestInit) => send(path, withAcknowledgement(path, init, bodies.length ? ["f1"] : []))) as typeof fetch;
    const bought = order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)])], { fulfilment: "delivery", effectiveFulfilment: "delivery" });
    const run = () => saveSheet(env({ orders: [bought], f, keys: book, ui: { sheet: "rec", f: { ["q:" + id(1)]: "11" } } }));
    expect(await run()).toMatchObject({ done: false });
    expect(await run()).toMatchObject({ done: true });
    expect(bodies[1]).toMatchObject({ acknowledge: ["f1"], units: "11", idempotencyKey: bodies[0]!.idempotencyKey });
    expect(bodies[0]!.acknowledge).toBeUndefined();
  });
});
