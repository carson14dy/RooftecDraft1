import { lineFulfilment, type MaterialEventInput } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { amountText, keyFor, type KeyBook, receiptBody, supplierCostBody } from "../../app/pages/project/materials/actions";
import { modelOf, NO_UI, type UiState } from "../../app/pages/project/materials/bag";
import type { EventView, Figures, LineView, MaterialsBody, OrderView, SupplierCostRow } from "../../app/pages/project/materials/data";
import { saveReceiptPhoto, saveSheet, type SaveEnv } from "../../app/pages/project/materials/save";

// A35b: what the Order and deliveries receipt photo, Returns and Costs send. The bodies are read against the server's routes (server/materials.ts,
// server/job-documents.ts); the writes run against a fake fetch that records each request. Synthetic data only.
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const TODAY = "2026-12-10";

const fig = (f: ReturnType<typeof lineFulfilment> & { ok: true }): Figures => Object.fromEntries(Object.entries(f.fulfilment).map(([k, v]) => [k, v.toString()])) as unknown as Figures;
let seq = 0;
const ev = (lineId: string, kind: EventView["kind"], units: number): EventView => ({ id: id(900 + ++seq), lineId, kind, units: String(units), occurredOn: "2026-12-02", receivedAs: null, note: null, jobDocumentId: null });
function line(n: number, label: string, ordered: number, events: EventView[] = []): LineView {
  const lid = id(n);
  const f = lineFulfilment(BigInt(ordered), events.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), 0n);
  if (!f.ok) throw new Error(f.code);
  return { id: lid, lineKey: label, label, sku: null, unit: "bundle", ordered: String(ordered), quantityUnknownReason: null, reorderOfLineId: null, fulfilment: { known: true, value: fig(f) }, events: events.map((e) => ({ ...e, lineId: lid })) };
}
const order = (n: number, source: OrderView["source"], lines: LineView[], o: Partial<OrderView> = {}): OrderView => ({
  id: id(n), agreementId: id(7), source, fulfilment: "delivery", supplierId: null, effectiveSupplierId: null, effectiveFulfilment: "delivery", settingId: null, complete: false, contractVersionId: id(8), changeVersionId: null, warnings: [],
  createdAt: "2026-12-01T16:00:00.000Z", lines, ready: { known: false, reason: "x" }, ...o,
});
const inv = (n: number, amount: string): SupplierCostRow => ({ id: id(n), kind: "supplier_invoice", amount, invoiceId: null, occurredOn: "2026-12-08", jobDocumentId: null });
const cred = (n: number, of: number, amount: string): SupplierCostRow => ({ id: id(n), kind: "supplier_credit", amount, invoiceId: id(of), occurredOn: "2026-12-09", jobDocumentId: null });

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
function env(o: { orders: OrderView[]; ui?: Partial<UiState>; f?: typeof fetch; files?: SaveEnv["files"]; keys?: KeyBook; filed?: Map<string, string>; gc?: boolean }): SaveEnv {
  const body: MaterialsBody = { orderGate: { allowed: true, releaseAt: "", reasons: [] }, orders: o.orders, suppliers: [] };
  const m = modelOf(body);
  return { f: o.f ?? fake().f, jobId: id(99), today: TODAY, ui: { ...NO_UI, ...o.ui }, files: o.files ?? {}, keys: o.keys ?? new Map(), filed: o.filed ?? new Map(), m, body, exec: m.exec, dv: null, head: null, noConfirmFile: o.gc === true };
}
const photo = { name: "slip.jpg", type: "image/jpeg", size: 12, arrayBuffer: async () => new TextEncoder().encode("jpeg").buffer as ArrayBuffer };

describe("amounts as typed", () => {
  it("allows zero only where the field may be zero (tax, rebate), and leaves an empty field out", () => {
    expect(amountText("0.00", true)).toEqual({ ok: true, value: "0.00" });
    expect(amountText("0", true)).toEqual({ ok: true, value: "0" });
    expect(amountText("0.00", false)).toEqual({ ok: false, err: "Enter an amount above zero." });
    expect(amountText("", true)).toEqual({ ok: true, value: null });
    expect(amountText("$1,337.50", false)).toEqual({ ok: true, value: "1337.50" });
    expect(amountText("9.400,00", true).ok).toBe(false);
    expect(amountText("-1", true).ok).toBe(false);
  });
  it("builds the bodies the routes read: the rebate only when typed, and an invoice id only on a credit", () => {
    expect(receiptBody({ key: "key-r-00001", subtotal: "1250.00", tax: "87.50", total: "1337.50", rebate: null, occurredOn: TODAY })).toEqual({ idempotencyKey: "key-r-00001", subtotal: "1250.00", tax: "87.50", total: "1337.50", occurredOn: TODAY });
    expect(receiptBody({ key: "key-r-00001", subtotal: "1250.00", tax: "0.00", total: "1250.00", rebate: "0.00", occurredOn: TODAY })).toMatchObject({ rebate: "0.00" });
    expect(supplierCostBody({ key: "key-c-00001", kind: "supplier_invoice", amount: "400.00", occurredOn: TODAY, invoiceId: id(60) })).not.toHaveProperty("invoiceId");
    expect(supplierCostBody({ key: "key-c-00001", kind: "supplier_credit", amount: "40.00", occurredOn: TODAY, invoiceId: id(60) })).toMatchObject({ kind: "supplier_credit", invoiceId: id(60) });
  });
});

describe("Receipt totals (PG-RCPT)", () => {
  const exec = () => order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)])]);
  const typed = { sub: "1,250.00", tax: "87.50", total: "1,337.50", rebate: "50.00" };

  it("posts the three amounts as plain dollars and the rebate, on the execution order, dated today", async () => {
    const { f, calls } = fake();
    const o = await saveSheet(env({ orders: [exec()], f, ui: { sheet: "rcpt", f: typed } }));
    expect(o).toEqual({ done: true, notice: "Receipt totals saved: $1,337.50" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", path: `/api/material-orders/${id(10)}/receipts`, body: { subtotal: "1250.00", tax: "87.50", total: "1337.50", rebate: "50.00", occurredOn: TODAY } });
    expect(calls[0]!.body.idempotencyKey.length).toBeGreaterThanOrEqual(8);
  });

  it("leaves an empty rebate out and accepts a tax of zero", async () => {
    const { f, calls } = fake();
    await saveSheet(env({ orders: [exec()], f, ui: { sheet: "rcpt", f: { sub: "100.00", tax: "0.00", total: "100.00" } } }));
    expect(calls[0]!.body).toMatchObject({ subtotal: "100.00", tax: "0.00", total: "100.00" });
    expect(calls[0]!.body).not.toHaveProperty("rebate");
  });

  it("checks the sum with the domain before anything is sent, and each field's own problem", async () => {
    const { f, calls } = fake();
    expect(await saveSheet(env({ orders: [exec()], f, ui: { sheet: "rcpt", f: { ...typed, total: "1,337.49" } } }))).toMatchObject({ done: false, err: { total: "The total is not the subtotal plus tax." } });
    expect(await saveSheet(env({ orders: [exec()], f, ui: { sheet: "rcpt", f: {} } }))).toMatchObject({ done: false, err: { sub: "Enter the subtotal.", tax: "Enter the tax, 0.00 if there is none.", total: "Enter the total." } });
    expect(await saveSheet(env({ orders: [exec()], f, ui: { sheet: "rcpt", f: { sub: "0.00", tax: "1.00", total: "abc", rebate: "x" } } }))).toMatchObject({ done: false, err: { sub: "Enter an amount above zero.", total: "Enter an amount like 12.50.", rebate: "Enter an amount like 12.50." } });
    expect(calls).toEqual([]);
  });

  it("keeps the key of the same typed values (a retry replays) and mints a new one for changed values", async () => {
    const keys: KeyBook = new Map();
    const a = fake(() => "offline");
    expect(await saveSheet(env({ orders: [exec()], f: a.f, keys, ui: { sheet: "rcpt", f: typed } }))).toMatchObject({ done: false, msg: "Nothing was saved. There is no connection." });
    const b = fake();
    await saveSheet(env({ orders: [exec()], f: b.f, keys, ui: { sheet: "rcpt", f: typed } }));
    expect(b.calls[0]!.body.idempotencyKey).toBe(a.calls[0]!.body.idempotencyKey);
    const c = fake();
    await saveSheet(env({ orders: [exec()], f: c.f, keys, ui: { sheet: "rcpt", f: { ...typed, rebate: "51.00" } } }));
    expect(c.calls[0]!.body.idempotencyKey).not.toBe(a.calls[0]!.body.idempotencyKey);
  });

  it("says the hold's own words, and keeps the sheet open", async () => {
    const { f } = fake(() => ({ status: 409, body: { error: "order_hold", message: "held" } }));
    expect(await saveSheet(env({ orders: [exec()], f, ui: { sheet: "rcpt", f: typed } }))).toEqual({ done: false, msg: "Orders are still held. Nothing was recorded.", stale: false });
  });
});

describe("Supplier invoice, credit and payment (PG-COST)", () => {
  const costOrder = (costs: SupplierCostRow[] = []) => order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)])], { supplierCosts: costs });

  it("posts an invoice and a payment to the execution order with the typed day, or today when none is typed, and no invoice id", async () => {
    const a = fake();
    expect(await saveSheet(env({ orders: [costOrder()], f: a.f, ui: { sheet: "cost", f: { cmode: "invoice", amount: "4,000.00", day: "Dec 8" } } }))).toEqual({ done: true, notice: "Supplier invoice recorded: $4,000.00. Supplier costs never change the customer’s contract, invoices or payments." });
    expect(a.calls[0]).toMatchObject({ path: `/api/material-orders/${id(10)}/supplier-costs`, body: { kind: "supplier_invoice", amount: "4000.00", occurredOn: "2026-12-08" } });
    expect(a.calls[0]!.body).not.toHaveProperty("invoiceId");
    const b = fake();
    await saveSheet(env({ orders: [costOrder()], f: b.f, ui: { sheet: "cost", f: { cmode: "payment", amount: "1500" } } }));
    expect(b.calls[0]!.body).toMatchObject({ kind: "supplier_payment", amount: "1500", occurredOn: TODAY });
  });

  it("a credit names its invoice and goes to that invoice's order; a change order's invoice is credited on its own order", async () => {
    const co = order(11, "change_order", [line(2, "Test vent", 4, [ev(id(2), "purchase", 4)])], { supplierCosts: [inv(61, "100000")] });
    const { f, calls } = fake();
    const o = await saveSheet(env({ orders: [costOrder([inv(60, "400000")]), co], f, ui: { sheet: "cost", f: { cmode: "credit", inv: id(61), amount: "200.00" } } }));
    expect(o).toMatchObject({ done: true });
    expect(calls[0]).toMatchObject({ path: `/api/material-orders/${id(11)}/supplier-costs`, body: { kind: "supplier_credit", amount: "200.00", invoiceId: id(61) } });
  });

  it("checks a credit against what is left on its invoice (the domain's room) before sending, to the cent", async () => {
    const orders = [costOrder([inv(60, "400000"), cred(62, 60, "150000")])];
    const { f, calls } = fake();
    const at = (amount: string) => saveSheet(env({ orders, f, ui: { sheet: "cost", f: { cmode: "credit", inv: id(60), amount } } }));
    expect(await at("2500.01")).toMatchObject({ done: false, err: { amount: "A credit cannot be more than what is left on its invoice: $2,500.00." } });
    expect(calls).toEqual([]);
    expect(await at("2500.00")).toMatchObject({ done: true });
    expect(await saveSheet(env({ orders, f, ui: { sheet: "cost", f: { cmode: "credit", amount: "1.00" } } }))).toMatchObject({ done: false, err: { inv: "Choose the invoice this credit is for." } });
  });

  it("shows the server's 409 when another credit landed first, and reads the page again", async () => {
    const { f } = fake(() => ({ status: 409, body: { error: "credit_exceeds_invoice", message: "Credits on an invoice never pass its amount." } }));
    expect(await saveSheet(env({ orders: [costOrder([inv(60, "400000")])], f, ui: { sheet: "cost", f: { cmode: "credit", inv: id(60), amount: "100.00" } } }))).toEqual({ done: false, msg: "Credits on this invoice would pass its amount. Nothing was recorded.", stale: true });
  });

  it("shows the hold's words for an invoice recorded while orders are held", async () => {
    const { f } = fake(() => ({ status: 409, body: { error: "order_hold", message: "held" } }));
    expect(await saveSheet(env({ orders: [costOrder()], f, ui: { sheet: "cost", f: { cmode: "invoice", amount: "10.00" } } }))).toEqual({ done: false, msg: "Orders are still held. Nothing was recorded.", stale: false });
  });

  it("asks for an amount above zero and a real day, and does not drop a typed reference or note the server cannot keep", async () => {
    const { f, calls } = fake();
    const run = (v: Record<string, string>) => saveSheet(env({ orders: [costOrder()], f, ui: { sheet: "cost", f: { cmode: "invoice", ...v } } }));
    expect(await run({})).toMatchObject({ done: false, err: { amount: "Enter the amount." } });
    expect(await run({ amount: "0.00", day: "soon" })).toMatchObject({ done: false, err: { amount: "Enter an amount above zero.", day: "Enter the day, like Dec 18." } });
    expect(await run({ amount: "5.00", ref: "INV-77" })).toMatchObject({ done: false, err: { ref: "A reference is not kept yet. Clear this field to save." } });
    expect(calls).toEqual([]);
  });

  it("keeps one key per intent: a retry replays, another amount is another request", async () => {
    const keys: KeyBook = new Map();
    const a = fake(() => "offline");
    await saveSheet(env({ orders: [costOrder()], f: a.f, keys, ui: { sheet: "cost", f: { cmode: "payment", amount: "10.00" } } }));
    const b = fake();
    await saveSheet(env({ orders: [costOrder()], f: b.f, keys, ui: { sheet: "cost", f: { cmode: "payment", amount: "10.00" } } }));
    expect(b.calls[0]!.body.idempotencyKey).toBe(a.calls[0]!.body.idempotencyKey);
    const c = fake();
    await saveSheet(env({ orders: [costOrder()], f: c.f, keys, ui: { sheet: "cost", f: { cmode: "payment", amount: "11.00" } } }));
    expect(c.calls[0]!.body.idempotencyKey).not.toBe(a.calls[0]!.body.idempotencyKey);
    expect(keyFor(new Map(), "x", {}).length).toBeGreaterThanOrEqual(8);
  });
});

describe("Returns (PG-ACT return)", () => {
  const delivered = () => order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 6)]), line(2, "Test cap", 4, [ev(id(2), "purchase", 4), ev(id(2), "delivered", 4)])]);
  const docOk = (c: Call) => (c.path.includes("job-documents") ? { status: 201, body: { document: { id: id(80) } } } : { status: 201, body: {} });

  it("files the photo as a return_photo first, then writes the returned event with its document, today", async () => {
    const { f, calls } = fake(docOk);
    const o = await saveSheet(env({ orders: [delivered()], f, files: { photo }, ui: { sheet: "act", mode: "return", actRow: id(1), f: { units: "2", note: "wrong color" } } }));
    expect(o).toEqual({ done: true, notice: "2 returned on Test shingle." });
    expect(calls.map((c) => c.path)).toEqual([`/api/projects/${id(99)}/job-documents`, `/api/material-order-lines/${id(1)}/events`]);
    expect(calls[0]!.headers).toMatchObject({ "x-rooftec-kind": "return_photo", "content-type": "image/jpeg" });
    expect(calls[1]!.body).toMatchObject({ kind: "returned", units: "2", occurredOn: TODAY, note: "wrong color", jobDocumentId: id(80) });
  });

  it("a return from the Returns tab names its line in the sheet", async () => {
    const { f, calls } = fake(docOk);
    expect(await saveSheet(env({ orders: [delivered()], f, files: { photo }, ui: { sheet: "act", mode: "return", f: { line: id(2), units: "4" } } }))).toMatchObject({ done: true });
    expect(calls[1]!.path).toBe(`/api/material-order-lines/${id(2)}/events`);
    expect(await saveSheet(env({ orders: [delivered()], ui: { sheet: "act", mode: "return", f: { units: "1" } } }))).toMatchObject({ done: false, err: { line: "Choose the line." } });
  });

  it("needs a photo and units up to what was delivered and not yet returned, and sends nothing otherwise", async () => {
    const { f, calls } = fake(docOk);
    const run = (units: string, files: SaveEnv["files"] = { photo }) => saveSheet(env({ orders: [delivered()], f, files, ui: { sheet: "act", mode: "return", actRow: id(1), f: { units } } }));
    expect(await run("2", {})).toMatchObject({ done: false, err: { photo: "A return needs a photo of the slip or the items." } });
    expect(await run("7")).toMatchObject({ done: false, err: { units: "More than was delivered. 6 can be returned." } });
    expect(await run("0")).toMatchObject({ done: false, err: { units: "Enter a whole number of units, 1 or more." } });
    expect(calls).toEqual([]);
    // Returned units are not returnable twice.
    const twice = order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 6), ev(id(1), "returned", 5)])]);
    expect(await saveSheet(env({ orders: [twice], f, files: { photo }, ui: { sheet: "act", mode: "return", actRow: id(1), f: { units: "2" } } }))).toMatchObject({ done: false, err: { units: "More than was delivered. 1 can be returned." } });
  });

  it("the General contractor files no return photo, so no return is written for him even if one is forced", async () => {
    const { f, calls } = fake(docOk);
    const o = await saveSheet(env({ orders: [delivered()], f, gc: true, files: { photo }, ui: { sheet: "act", mode: "return", actRow: id(1), f: { units: "1" } } }));
    expect(o).toEqual({ done: false, msg: "Only the Owner or an Admin records a return, with its photo." });
    expect(calls).toEqual([]);
  });

  it("does not file the photo again on a retry after the event was refused, and says the refusal", async () => {
    const filed = new Map<string, string>();
    const keys: KeyBook = new Map();
    let refuse = true;
    const { f, calls } = fake((c) => (c.path.includes("job-documents") ? docOk(c) : refuse ? { status: 409, body: { error: "return_exceeds_delivered", message: "More units are returned than were delivered or accepted." } } : { status: 201, body: {} }));
    const e = () => env({ orders: [delivered()], f, filed, keys, files: { photo }, ui: { sheet: "act", mode: "return", actRow: id(1), f: { units: "2" } } });
    expect(await saveSheet(e())).toMatchObject({ done: false, msg: "More units are returned than were delivered or accepted." });
    refuse = false;
    expect(await saveSheet(e())).toMatchObject({ done: true });
    expect(calls.filter((c) => c.path.includes("job-documents"))).toHaveLength(1);
    const events = calls.filter((c) => c.path.includes("/events"));
    expect(events[1]!.body.idempotencyKey).toBe(events[0]!.body.idempotencyKey);
  });
});

describe("The receipt photo (Order and deliveries)", () => {
  const exec = () => order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)])]);

  it("files the chosen file at once as a job document of kind receipt", async () => {
    const { f, calls } = fake((c) => ({ status: 201, body: { document: { id: id(80) }, c: c.path } }));
    const o = await saveReceiptPhoto(env({ orders: [exec()], f }), photo);
    expect(o).toEqual({ done: true, notice: "Receipt stored as a job document." });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", path: `/api/projects/${id(99)}/job-documents` });
    expect(calls[0]!.headers).toMatchObject({ "x-rooftec-kind": "receipt", "x-rooftec-file-name": "slip.jpg" });
  });

  it("refuses a file that is not a PDF or photo, and sends none for the General contractor", async () => {
    const { f, calls } = fake();
    expect(await saveReceiptPhoto(env({ orders: [exec()], f }), { ...photo, name: "x.exe", type: "application/octet-stream" })).toEqual({ done: false, msg: "This file is not a PDF or photo." });
    expect(await saveReceiptPhoto(env({ orders: [exec()], f, gc: true }), photo)).toEqual({ done: false, msg: "Only the Owner or an Admin attaches a receipt file." });
    expect(calls).toEqual([]);
  });

  it("says the server's refusal when the upload is refused", async () => {
    const { f } = fake(() => ({ status: 403, body: { error: "forbidden", message: "Your role does not allow this." } }));
    expect(await saveReceiptPhoto(env({ orders: [exec()], f }), photo)).toEqual({ done: false, msg: "Your role does not allow this." });
  });
});
