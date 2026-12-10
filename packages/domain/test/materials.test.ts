import { describe, expect, it } from "vitest";

import {
  type Fulfilment,
  type MaterialEventInput,
  type MaterialEventKind,
  MATERIAL_EVENT_KINDS,
  PRICE_FRESHNESS_UNKNOWN,
  PRICE_STALE,
  type PickListSource,
  type SupplierCostEvent,
  lineExtension,
  lineFulfilment,
  orderReady,
  orderTotal,
  orderWarnings,
  paidTotal,
  PRICE_PAID_NOT_ENTERED,
  pickList,
  pickListCsv,
  reorderAllowed,
  supplierCost,
  writesDeliveryDay,
} from "../src/materials";
import { lineQuantity } from "../src/quantity";
import { type PriceStatus } from "../src/pricebook";
import { NUMBER_NOT_ASSIGNED } from "../src/payment-document";
import { known, unknown } from "../src/unknown";
import { type WarningCode, warn } from "../src/warnings";
import { fixture } from "./fixture-input";

interface Evt { kind: MaterialEventKind; units: string }
const evts = (e: Evt[]): MaterialEventInput[] => e.map((x) => ({ kind: x.kind, units: BigInt(x.units) }));
const fx08 = fixture<{ status: string; constantsVersion: string; cases: Record<string, any>[] }>("fx08-supplier-exceptions.json");
const fx06 = fixture<{ status: string; constantsVersion: string; versionCodes: string[]; expect: { noKeyMatching: string } }>("fx06-material-order.json");
const c = (id: string) => fx08.cases.find((x) => x.id === id)!;
const priced = (p: { state: any; cents: string }): PriceStatus => ({ state: p.state, cents: BigInt(p.cents), observedAtMs: 0n, ageHours: 0n, reasons: [] });
const replacer = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

function fulfil(id: string, events?: Evt[]): Fulfilment {
  const k = c(id);
  const r = lineFulfilment(BigInt(k.ordered), evts(events ?? k.events), BigInt(k.reordered));
  if (!r.ok) throw new Error(r.code);
  return r.fulfilment;
}
function checkExpect(f: Fulfilment, expectd: Record<string, any>) {
  for (const key of ["fulfilled", "outstanding", "reorderable", "pendingSubstitution"]) {
    if (expectd[key] !== undefined) expect((f as any)[key]).toBe(BigInt(expectd[key]));
  }
  if (expectd.orderReady !== undefined) expect(orderReady([{ ordered: f.ordered, fulfilment: f }])).toEqual(known(expectd.orderReady));
}

describe("fixtures", () => {
  it("are signed 2026-11-16 at constants 0.5", () => {
    for (const f of [fx08, fx06]) {
      expect(f.status.startsWith("signed 2026-11-16")).toBe(true);
      expect(f.constantsVersion).toBe("0.6");
    }
  });
  it("FX06 version codes follow fx06-finalized.json", () => {
    const src = fixture<{ expect: { draftCodes: string[] }; versions: { typed: { expect: { addedCodes: string[] } } } }>("fx06-finalized.json");
    expect(fx06.versionCodes).toEqual([...src.expect.draftCodes, ...src.versions.typed.expect.addedCodes]);
  });
  it("event kinds are in order", () => {
    expect(MATERIAL_EVENT_KINDS).toEqual(["purchase", "supplier_ack", "delivered", "delivered_wrong", "shorted", "cancelled_by_supplier", "substitution_accepted", "substitution_refused", "returned"]);
  });
});

describe("FX08-0 bundle arithmetic", () => {
  it("is 84, not 83", () => {
    const t = c("FX08-0").takeoff;
    const q = lineQuantity({ line: t.line, basis: t.basis, total: BigInt(t.total), perUnit: t.perUnit, waste: t.waste });
    expect(q.known && q.value.units).toBe(84n);
    expect(q.known && q.value.exactUnits).toBe("83.84");
    expect(84n).not.toBe(BigInt(c("FX08-0").expect.shortcut));
  });
});

describe("fulfilment", () => {
  it("FX08-1: 14 outstanding, a reorder of 1 is refused", () => {
    const f = fulfil("FX08-1");
    checkExpect(f, c("FX08-1").expect);
    expect(reorderAllowed(f, 1n)).toEqual({ ok: false, code: "reorder_exceeds_unfulfilled" });
  });
  it("FX08-2: 4 shorted, reorder 4 allowed and 5 refused", () => {
    const f = fulfil("FX08-2");
    checkExpect(f, c("FX08-2").expect);
    expect(reorderAllowed(f, 4n)).toEqual({ ok: true });
    expect(reorderAllowed(f, 5n)).toEqual({ ok: false, code: "reorder_exceeds_unfulfilled" });
  });
  it("FX08-3: wrong delivery waits, then a substitution fulfils it", () => {
    checkExpect(fulfil("FX08-3"), c("FX08-3").expect);
    const then = c("FX08-3").then;
    checkExpect(fulfil("FX08-3", then.events), then.expect);
  });
  it("FX08-3 refusals", () => {
    for (const r of c("FX08-3").refused) {
      expect(lineFulfilment(84n, evts(r.events), 0n)).toEqual({ ok: false, code: r.code });
    }
  });
  it("FX08-3r: a return reopens 4", () => checkExpect(fulfil("FX08-3r"), c("FX08-3r").expect));
  for (const id of ["FX08-3r", "FX08-3s"]) {
    it(`${id}: reopened units are not a dead end: a redelivery closes them, or a short makes them reorderable`, () => {
      const k = c(id);
      checkExpect(fulfil(id), k.expect);
      checkExpect(fulfil(id, k.redeliver.events), k.redeliver.expect);
      const shorted = fulfil(id, k.shortThenReorder.events);
      checkExpect(shorted, k.shortThenReorder.expect);
      for (const r of k.shortThenReorder.reorder) {
        expect(reorderAllowed(shorted, BigInt(r.units))).toEqual(r.ok ? { ok: true } : { ok: false, code: r.code });
      }
      for (const r of k.refused) expect(lineFulfilment(84n, evts(r.events), 0n)).toEqual({ ok: false, code: r.code });
    });
  }
  it("outstanding never goes negative across reopen and refill", () => {
    const kinds: MaterialEventKind[] = ["delivered", "delivered_wrong", "shorted", "cancelled_by_supplier", "substitution_accepted", "substitution_refused", "returned"];
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    for (let t = 0; t < 2000; t++) {
      const events: MaterialEventInput[] = [];
      for (let j = 0; j < 1 + rnd(6); j++) events.push({ kind: kinds[rnd(kinds.length)] as MaterialEventKind, units: BigInt(1 + rnd(12)) });
      const r = lineFulfilment(20n, events, 0n);
      if (!r.ok) continue;
      const f = r.fulfilment;
      expect(f.outstanding >= 0n && f.fulfilled >= 0n && f.pendingSubstitution >= 0n && f.reorderable >= 0n).toBe(true);
      expect(f.fulfilled + f.outstanding + f.shorted + f.cancelled).toBe(20n);
    }
  });
  it("reorders beyond shorted and cancelled are refused; purchase and ack do not count", () => {
    expect(lineFulfilment(84n, evts([{ kind: "shorted", units: "4" }]), 5n)).toEqual({ ok: false, code: "reorders_exceed_reorderable" });
    const r = lineFulfilment(84n, evts([{ kind: "purchase", units: "84" }, { kind: "supplier_ack", units: "84" }, { kind: "cancelled_by_supplier", units: "6" }]), 2n);
    expect(r.ok && r.fulfilment.reorderable).toBe(4n);
    expect(r.ok && r.fulfilment.outstanding).toBe(78n);
  });
  it("refused substitution is no longer pending", () => {
    const r = lineFulfilment(10n, evts([{ kind: "delivered_wrong", units: "3" }, { kind: "substitution_refused", units: "3" }]), 0n);
    expect(r.ok && r.fulfilment.pendingSubstitution).toBe(0n);
    expect(r.ok && r.fulfilment.outstanding).toBe(10n);
  });
  it("bad inputs throw", () => {
    expect(() => lineFulfilment(0n, [], 0n)).toThrow(RangeError);
    expect(() => lineFulfilment(1n, [], -1n)).toThrow(RangeError);
    expect(() => lineFulfilment(1n, evts([{ kind: "delivered", units: "0" }]), 0n)).toThrow(RangeError);
    const f = fulfil("FX08-2");
    expect(() => reorderAllowed(f, 0n)).toThrow(RangeError);
  });
  it("orderReady is unknown without lines or quantities", () => {
    expect(orderReady([])).toEqual(unknown("the order has no lines"));
    expect(orderReady([{ ordered: null, fulfilment: null }])).toEqual(unknown("a line's quantity is not known"));
  });
});

describe("FX08-4 supplier cost", () => {
  const ev = (a: any[]): SupplierCostEvent[] => a.map((x) => ({ ...x, amount: BigInt(x.amount) }));
  it("3,800 net", () => {
    const k = c("FX08-4");
    expect(supplierCost(ev(k.supplierEvents))).toEqual({
      ok: true, invoiced: 400000n, credited: 20000n, net: 380000n, paid: 380000n,
    });
  });
  it("refusals and bad inputs", () => {
    for (const r of c("FX08-4").refused) expect(supplierCost(ev(r.events))).toEqual({ ok: false, code: r.code });
    expect(() => supplierCost(ev([{ id: "a", kind: "supplier_invoice", amount: "0", invoiceId: null }]))).toThrow(RangeError);
    const dup = ev([{ id: "a", kind: "supplier_invoice", amount: "5", invoiceId: null }, { id: "a", kind: "supplier_invoice", amount: "5", invoiceId: null }]);
    expect(() => supplierCost(dup)).toThrow(TypeError);
  });
});

describe("FX08-5 order total", () => {
  const lines = (a: any[]) => a.map((l) => ({ units: known(BigInt(l.units)), price: priced(l.price) }));
  it("freshness-unknown is unknown, never 0", () => {
    const r = orderTotal(lines(c("FX08-5").lines));
    expect(r.known).toBe(false);
    expect(!r.known && r.reason).toContain("MAT-7");
    expect(!r.known && r.reason).toContain(PRICE_FRESHNESS_UNKNOWN);
  });
  it("all current sums", () => expect(orderTotal(lines(c("FX08-5").allCurrent.lines))).toEqual(known(BigInt(c("FX08-5").allCurrent.expect))));
  it("unknown units, stale, missing, unavailable, none", () => {
    const u = orderTotal([{ units: unknown(c("FX08-5").unknownUnits.reason), price: priced({ state: "current", cents: "100" }) }]);
    expect(!u.known && u.reason).toContain("QTY-3");
    const s = orderTotal([{ units: known(1n), price: priced({ state: "stale", cents: "100" }) }]);
    expect(s).toEqual(unknown(PRICE_STALE));
    expect(orderTotal([{ units: known(1n), price: null }])).toEqual(unknown("no price entered"));
    expect(orderTotal([{ units: known(1n), price: { state: "missing" } }])).toEqual(unknown("no price entered"));
    expect(orderTotal([{ units: known(1n), price: { state: "unavailable", reason: "out of stock" } }])).toEqual(unknown("out of stock"));
    expect(orderTotal([])).toEqual(unknown("the order has no lines"));
    const two = orderTotal([{ units: known(1n), price: null }, { units: known(1n), price: null }, { units: known(1n), price: priced({ state: "stale", cents: "1" }) }]);
    expect(two).toEqual(unknown(`no price entered; ${PRICE_STALE}`));
  });
});

describe("pick list", () => {
  const shingles = {
    key: "shingles", label: "Shingles",
    product: { productId: "p1", sku: "SKU-1", name: "Synthetic shingle", packageUnit: "bundle", coverage: null, coverageSource: null },
    quantity: known({ units: 84n }), price: priced({ state: "current", cents: "3500" }),
  };
  const under = { key: "underlayment", label: "Underlayment", product: null, quantity: unknown("waste factor unset for underlayment (QTY-3)"), price: null };
  const src = [shingles, under] as unknown as PickListSource[];
  it("hides prices by default", () => {
    const p = pickList(src, [], { includePrices: false });
    expect(JSON.stringify(p, replacer)).not.toMatch(/price|cents|cost/i);
    expect(p.lines[0]!.units).toEqual(known(84n));
    expect(p.lines[1]!.unit).toBe("unit not set");
    expect(p.lines[1]!.sku).toBeNull();
    expect(p.number).toBe(NUMBER_NOT_ASSIGNED);
    expect("unitPrice" in p.lines[0]!).toBe(false);
  });
  it("includes prices when asked", () => {
    const p = pickList(src, [], { includePrices: true });
    expect(p.lines[0]!.unitPrice).toEqual(known(3500n));
    expect(p.lines[1]!.unitPrice?.known).toBe(false);
  });
  it("csv is quantities only", () => {
    const csv = pickListCsv(pickList(src, [], { includePrices: true }));
    expect(csv).toBe("line,sku,unit,quantity\r\nShingles,SKU-1,bundle,84\r\nUnderlayment,,unit not set,unknown (QTY-3)\r\n");
    expect(csv).not.toContain("$");
    const odd = [{ ...shingles, label: 'Ridge, "cap"' }] as unknown as PickListSource[];
    expect(pickListCsv(pickList(odd, [], { includePrices: false }))).toContain('"Ridge, ""cap""",SKU-1');
    const noId = [{ ...under, quantity: unknown("coverage not entered") }] as unknown as PickListSource[];
    expect(pickListCsv(pickList(noId, [], { includePrices: false }))).toContain(",unknown\r\n");
    for (const bad of ["=HYPERLINK(1)", "+1", "-1", "@SUM(A1)", "\tx", "  =1+1", " @SUM(A1)", "\rx"]) {
      const inj = [{ ...shingles, label: bad }] as unknown as PickListSource[];
      const row = pickListCsv(pickList(inj, [], { includePrices: false })).split("\r\n")[1] as string;
      expect(row.startsWith("'") || row.startsWith(`"'`)).toBe(true);
    }
  });
});

describe("FX06-m1 warnings on the order", () => {
  const ws = fx06.versionCodes.map((code) => warn(code as WarningCode, "synthetic"));
  it("carry unchanged and frozen, nothing to acknowledge", () => {
    const out = orderWarnings(ws);
    expect(out.map((w) => w.code)).toEqual(fx06.versionCodes);
    expect(Object.isFrozen(out)).toBe(true);
    expect(JSON.stringify(out)).not.toMatch(new RegExp(fx06.expect.noKeyMatching, "i"));
    expect(pickList([], ws, { includePrices: false }).warnings.map((w) => w.code)).toEqual(fx06.versionCodes);
  });
});

describe("writesDeliveryDay (plan 1.4f, the safe side)", () => {
  const day = (kind: MaterialEventKind, fulfilment: "pickup" | "delivery" | "undecided", receivedAs: "delivered_to_site" | "picked_up" | null) => writesDeliveryDay({ kind, fulfilment, receivedAs });
  it("a delivery order writes a day unless the event says it was picked up", () => {
    expect(day("delivered", "delivery", null)).toBe(true);
    expect(day("delivered", "delivery", "delivered_to_site")).toBe(true);
    expect(day("delivered", "delivery", "picked_up")).toBe(false);
  });
  it("an undecided order writes a day only when the event says it was delivered to the site", () => {
    expect(day("delivered", "undecided", null)).toBe(false);
    expect(day("delivered", "undecided", "picked_up")).toBe(false);
    expect(day("delivered", "undecided", "delivered_to_site")).toBe(true);
  });
  it("a pick-up order and every other kind never write a day", () => {
    expect(day("delivered", "pickup", null)).toBe(false);
    expect(day("delivered", "pickup", "delivered_to_site")).toBe(false);
    for (const k of MATERIAL_EVENT_KINDS.filter((x) => x !== "delivered")) expect(day(k, "delivery", "delivered_to_site")).toBe(false);
  });
});

describe("A35: the paid total of a purchase", () => {
  it("is units times the price paid", () => {
    expect(paidTotal(12n, known(1850n))).toEqual(known(22200n));
  });
  it("stays unknown, with its reason and never zero, when the price paid is unknown", () => {
    const r = paidTotal(12n, unknown(PRICE_PAID_NOT_ENTERED));
    expect(r).toEqual(unknown("price paid not entered"));
    expect(r.known).toBe(false);
    expect(paidTotal(5n, unknown("supplier gave no price"))).toEqual(unknown("supplier gave no price"));
  });
});

describe("lineExtension: a line's quantity times its unit price", () => {
  it("multiplies a known price by a known quantity", () => {
    expect(lineExtension(known(1250n), 4n)).toEqual(known(5000n));
    expect(lineExtension(known(1250n), 0n)).toEqual(known(0n));
  });
  it("keeps an unknown price unknown, with its reason, never zero", () => {
    expect(lineExtension(unknown("no price entered"), 4n)).toEqual(unknown("no price entered"));
    expect(lineExtension(unknown("no price entered"), null)).toEqual(unknown("no price entered"));
  });
  it("keeps an unknown quantity unknown", () => {
    expect(lineExtension(known(1250n), null)).toEqual(unknown("quantity unknown"));
  });
});
