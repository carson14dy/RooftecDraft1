import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// A43: the Pricebook for every role, in the routes and in the database. Owner first (Carson, 2026-12-09): Sales stay refused on the company customer
// base rates exactly as A18 has it. Synthetic data only.
describe.skipIf(!hasDatabase)("A43: the Pricebook for every role", () => {
  let w: World;
  let gc: Member;
  let pm: Member;
  let salesGrant: Member;
  let ids: Record<string, string>;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a43r") });
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a43r@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a43r@company-a.test");
    salesGrant = await w.addMember(w.companyA, "estimator", "sales-grant-a43r@company-a.test");
    await w.pool.query("update membership set internal_cost_grant = true where id = $1", [salesGrant.membershipId]);
    ids = await addPrices(w, w.ownerA, ODD_PRICES);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const get = (m: Member, path: string) => w.request(m, "GET", `/api/${path}`);
  const post = (m: Member, path: string, body: unknown = {}) => w.request(m, "POST", `/api/${path}`, body);
  const put = (m: Member, id: string, value: unknown) => w.request(m, "PUT", `/api/rates/${id}`, { value });
  const products = (body: { lines: Array<{ products: Array<Record<string, unknown>> }> }) => body.lines.flatMap((l) => l.products);
  const setting = async (m: Member, id: string) => ((await get(m, "settings")).body.settings as Array<Record<string, unknown>>).find((s) => s.id === id)!;

  it("Sales: product states and no costs, in the pricebook and everywhere a price is sent", async () => {
    const book = await get(w.estimatorA, "pricebook");
    expect(book.status).toBe(200);
    expect(book.body.showsCosts).toBe(false);
    const list = products(book.body);
    expect(list.length).toBe(9);
    for (const p of list) {
      expect(p.state, String(p.name)).toBe("current");
      for (const k of ["unitPrice", "lastGood", "history", "reasons", "cents", "price"]) expect(k in p, `${p.name} ${k}`).toBe(false);
    }
    expect(JSON.stringify(book.body)).not.toMatch(/71\.37|99\.47|907\.31|unitPrice/);
    expect((await get(w.estimatorA, "pricebook/costs")).status).toBe(403);
    expect((await post(w.estimatorA, `pricebook/products/${ids.shingles}/prices`, { price: "1.00", source: "store web listing" })).status).toBe(403);
    expect((await post(w.estimatorA, `pricebook/products/${ids.shingles}/restore`)).status).toBe(403);
    expect((await post(w.estimatorA, "pricebook/import/preview")).status).toBe(403);
    // Sales stay refused on the company customer base rates, as A18 has it.
    expect((await put(w.estimatorA, "PRC-1", "380.00")).status).toBe(403);
    expect("value" in (await setting(w.estimatorA, "PRC-1"))).toBe(false);
  });

  it("the General contractor reads products and the recipe, and changes supplier prices, flags, restores and suppliers; never a product", async () => {
    const book = await get(gc, "pricebook");
    expect(book.status).toBe(200);
    expect(book.body.recipe.lines.length).toBe(9);
    expect(products(book.body).length).toBe(9);
    // He sees supplier prices (plan 1.4c rule 3), and only those: no margin, overhead or job cost rides along.
    expect(book.body.showsCosts).toBe(true);
    expect(products(book.body).find((p) => p.id === ids.shingles)).toMatchObject({ unitPrice: "71.37", lastGood: { price: "71.37" } });
    expect(JSON.stringify(book.body)).not.toMatch(/margin|overhead|PRC-/i);
    const costs = await get(gc, "pricebook/costs");
    expect(costs.status).toBe(200);
    expect(JSON.stringify(costs.body.supplierPrices)).toContain("71.37");

    const made = await post(gc, `pricebook/products/${ids.drip_edge}/prices`, { price: "9.10", source: "store web listing" });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await post(gc, `pricebook/products/${ids.drip_edge}/flags`, { kind: "stale", reason: "Synthetic check" })).status).toBe(201);
    const dbRow = (await w.pool.query("select entered_by, source, price_cents::text as c from price_event where product_id = $1 and price_cents = 910", [ids.drip_edge])).rows[0];
    expect(dbRow).toEqual({ entered_by: gc.userId, source: "store web listing", c: "910" });

    // A supplier is changed by him (material.manage is his, A14); a product is not.
    const sup = await post(gc, "suppliers", { idempotencyKey: key("sup"), name: "Synthetic Yard", kind: "other" });
    expect(sup.status, JSON.stringify(sup.body)).toBe(201);
    expect((await w.request(gc, "PATCH", `/api/suppliers/${sup.body.supplier.id}`, { revision: sup.body.supplier.revision, name: "Synthetic Yard Two" })).status).toBe(200);
    expect((await post(gc, "pricebook/products", { recipeLine: "drip_edge", packageUnit: "piece", name: "Synthetic gc" })).status).toBe(403);
    expect((await w.request(gc, "PATCH", `/api/pricebook/products/${ids.drip_edge}`, { revision: 1, name: "Synthetic gc" })).status).toBe(403);

    // Labor rates: his; a customer rate: never.
    expect((await put(gc, "LAB-1", "104.00")).status).toBe(201);
    expect((await put(gc, "LAB-3", "13.00")).status).toBe(201);
    expect((await put(gc, "PRC-1", "380.00")).status).toBe(403);
    expect((await put(gc, "PRC-2", "380.00")).status).toBe(403);
    expect((await w.request(w.ownerA, "POST", "/api/rates/LAB-1/restore", {})).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", "/api/rates/LAB-3/restore", {})).status).toBe(200);
  });

  it("the General contractor gets no customer rate, hidden-condition customer price, standing price, or overhead or margin row", async () => {
    const rows = (await get(gc, "settings")).body.settings as Array<Record<string, unknown>>;
    for (const id of ["PRC-1", "PRC-2", "PRC-3", "PRC-5", "PRC-6", "PRC-7", "PRC-8", "PRC-9", "PRC-10"]) {
      const row = rows.find((r) => r.id === id)!;
      expect("value" in row, id).toBe(false);
      expect("signedValue" in row, id).toBe(false);
    }
    expect((await get(gc, "settings/PRC-1/history")).status).toBe(403);
    expect((await get(gc, "company/rates")).status).toBe(403);
    const asOwner = await post(w.ownerA, "pricebook/standing-prices", { label: "Synthetic emergency tarp", price: "250.00", note: "Synthetic" });
    expect(asOwner.status, JSON.stringify(asOwner.body)).toBe(201);
    for (const m of [gc, pm, w.estimatorA, salesGrant, w.crewA]) {
      expect((await get(m, "pricebook/standing-prices")).status, m.email).toBe(403);
      expect((await post(m, "pricebook/standing-prices", { label: "Synthetic", price: "1.00" })).status, m.email).toBe(403);
    }
    // Nothing the General contractor reads names the standing price or an overhead or margin amount.
    const seen = JSON.stringify([(await get(gc, "pricebook")).body, (await get(gc, "pricebook/costs")).body, rows]);
    expect(seen).not.toMatch(/emergency tarp|250\.00/);
  });

  it("Owner/Admin: a standing price is a record; no price entered stays unknown, never zero; the history stays", async () => {
    expect((await post(w.ownerA, "pricebook/standing-prices", { label: "Synthetic tarp two" })).body).toMatchObject({ state: "unknown", price: null });
    for (const bad of ["0", "0.00", "-1.00", "1.234", 5]) expect((await post(w.ownerA, "pricebook/standing-prices", { label: "Synthetic bad", price: bad })).status, String(bad)).toBe(400);
    expect((await post(w.ownerA, "pricebook/standing-prices", { label: "synthetic emergency tarp", price: "275.00" })).status).toBe(201);
    const list = (await get(w.ownerA, "pricebook/standing-prices")).body;
    expect(list.standingPrices.find((s: { label: string }) => s.label.toLowerCase() === "synthetic emergency tarp")).toMatchObject({ state: "set", price: "275.00" });
    expect(list.history.filter((s: { label: string }) => s.label.toLowerCase() === "synthetic emergency tarp").length).toBe(2);
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update standing_price set label = 'x'"))).toMatch(/^42501:/);
  });

  it("the General contractor, Sales and a Project manager read the pitch step, the pitch bound and coverage, and are refused a change; the Owner changes the first two", async () => {
    for (const m of [gc, w.estimatorA, salesGrant, pm]) {
      const lab2 = await setting(m, "LAB-2");
      const lab4 = await setting(m, "LAB-4");
      expect(lab2, m.email).toMatchObject({ id: "LAB-2", customizable: true });
      expect("value" in lab2 && "value" in lab4, m.email).toBe(true);
      expect((await put(m, "LAB-2", "6.00")).status, m.email).toBe(403);
      expect((await put(m, "LAB-4", { rise: "12.00", inclusive: true })).status, m.email).toBe(403);
      expect((await put(m, "MAT-2", "30.0")).status, m.email).toBe(403);
      // Coverage: read with the product, changed by nobody.
      const book = await get(m, "pricebook");
      expect(book.status, m.email).toBe(200);
      expect(book.body.lines.find((l: { key: string }) => l.key === "underlayment").products[0].coverage, m.email).toBe("1000");
      expect(book.body.lines.find((l: { key: string }) => l.key === "shingles").coverageFromConstants, m.email).toMatchObject({ constant: "MAT-2" });
    }
    expect((await put(w.crewA, "LAB-2", "6.00")).status).toBe(403);
    expect((await get(w.crewA, "pricebook")).status).toBe(403);
    // A coverage never changes once a price is observed, for the Owner too; MAT-2 takes no custom value for anyone.
    expect((await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${ids.underlayment}`, { revision: 1, coverage: "500", coverageSource: "synthetic" })).status).toBe(400);
    expect((await put(w.ownerA, "MAT-2", "30.0")).status).toBe(403);
    // The Owner's view of the Rates tab offers the change: the line is typeable by the Owner and set by PUT.
    expect((await put(w.ownerA, "LAB-2", "6.00")).status).toBe(201);
    expect((await put(w.ownerA, "LAB-4", { rise: "12.00", inclusive: true })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/rates/LAB-2/restore", {})).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", "/api/rates/LAB-4/restore", {})).status).toBe(200);
    // The database holds the same line: only the Owner or an Admin writes LAB-2 or LAB-4.
    for (const m of [gc, pm, salesGrant]) {
      expect(await asMember(w, m, (c) => attemptWithMessage(c, "insert into custom_rate (company_id, constant_id, value_after) values (app_company_id(), 'LAB-2', '6.00')")), m.email).toMatch(/^42501:/);
    }
  });

  it("GET /api/me/access: the General contractor's Pricebook is Read with the price writes as a partial right, never Full; the Owner's is Full", async () => {
    const area = async (m: Member) => ((await get(m, "me/access")).body.areas as Array<{ area: string; level: string; partial: string[] }>).find((a) => a.area === "pricebook")!;
    expect(await area(gc)).toMatchObject({ level: "read", partial: ["pricebook.price"] });
    expect((await area(w.ownerA)).level).toBe("full");
    expect((await area(w.estimatorA)).level).toBe("read");
    // He still changes a supplier price, and cannot add a product.
    expect((await post(gc, `pricebook/products/${ids.drip_edge}/prices`, { price: "9.20", source: "store web listing" })).status).toBe(201);
    expect((await post(gc, "pricebook/products", { recipeLine: "drip_edge", packageUnit: "piece", name: "Synthetic gc two" })).status).toBe(403);
  });

  it("Restore the default on a supplier price: the price reads unknown, never $0 and never the last value, and the history stays", async () => {
    const id = ids.starter!;
    const before = (await get(w.ownerA, "pricebook")).body;
    const row = (b: typeof before) => products(b).find((p) => p.id === id)!;
    expect(row(before)).toMatchObject({ state: "current", unitPrice: "43.91" });
    const eventsBefore = (await w.pool.query("select count(*)::int as n from price_event where product_id = $1", [id])).rows[0].n;

    const restored = await post(gc, `pricebook/products/${id}/restore`);
    expect(restored.status, JSON.stringify(restored.body)).toBe(201);
    expect(restored.body.status).toEqual({ state: "missing" });
    const after = row((await get(w.ownerA, "pricebook")).body);
    expect(after.state).toBe("missing");
    expect(after.lastGood).toBeNull();
    expect("unitPrice" in after).toBe(false);
    expect(JSON.stringify(after)).not.toMatch(/"unitPrice"|"price":"0/);
    // Every earlier event is still on file, with the restore beside it.
    const events = (await w.pool.query("select kind, price_cents::text as c, reason from price_event where product_id = $1 order by seq", [id])).rows;
    expect(events.length).toBe(eventsBefore + 1);
    expect(events[0]).toMatchObject({ kind: "observed", c: "4391" });
    expect(events.at(-1)).toMatchObject({ kind: "restored_default" });
    expect(events.every((e) => e.c !== "0")).toBe(true);
    // Nothing is left to restore; a new observed price brings the product back.
    expect((await post(gc, `pricebook/products/${id}/restore`)).status).toBe(409);
    expect((await post(gc, `pricebook/products/${id}/prices`, { price: "44.00", source: "store web listing" })).status).toBe(201);
    expect(row((await get(w.ownerA, "pricebook")).body)).toMatchObject({ state: "current", unitPrice: "44.00" });
  });

  it("a retried restore with the same key answers as the first call; \"no price\" is only for a new key", async () => {
    const id = ids.vents!;
    const k = key("restore-retry");
    expect((await post(w.ownerA, `pricebook/products/${id}/prices`, { price: "6.00", source: "store web listing" })).status).toBe(201);
    const first = await post(gc, `pricebook/products/${id}/restore`, { key: k });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const again = await post(gc, `pricebook/products/${id}/restore`, { key: k });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.status).toEqual({ state: "missing" });
    expect((await w.pool.query("select count(*)::int as n from price_event where idempotency_key = $1", [k])).rows[0].n).toBe(1);
    expect((await post(gc, `pricebook/products/${id}/restore`, { key: key("restore-new") })).status).toBe(409);
  });

  it("a stored Pricebook level equal to the General contractor's default keeps pricebook.price; a lower one removes it", async () => {
    const level = (l: string) => post(w.ownerA, "permissions/roles", { role: "general_contractor", area: "pricebook", level: l });
    const area = async () => ((await get(gc, "me/access")).body.areas as Array<{ area: string; level: string; partial: string[] }>).find((a) => a.area === "pricebook")!;
    try {
      expect((await level("read")).status).toBe(201);
      expect(await area()).toMatchObject({ level: "read", partial: ["pricebook.price"] });
      expect((await post(gc, `pricebook/products/${ids.drip_edge}/prices`, { price: "9.30", source: "store web listing" })).status).toBe(201);
      expect((await level("none")).status).toBe(201);
      expect((await get(gc, "me/access")).body.areas.find((a: { area: string }) => a.area === "pricebook").partial ?? []).not.toContain("pricebook.price");
      expect((await post(gc, `pricebook/products/${ids.drip_edge}/prices`, { price: "9.40", source: "store web listing" })).status).toBe(403);
    } finally {
      expect((await level("read")).status).toBe(201);
    }
  });

  // A43b T1: the book's `may.suppliers` equals what POST /api/suppliers actually does (database trigger included) AND the Pricebook's own right (pricebook.manage, the route
  // gate of POST /api/pricebook/products); `may.suppliersRead` equals GET /api/suppliers. The General contractor writes a supplier through the route (material.manage, Project
  // Materials P-75) but the Pricebook's Suppliers tab is held back from him by permissions.md:107 (A43b, an open item for Carson).
  describe("the Suppliers verbs equal the /suppliers routes", () => {
    const outcome = async (m: Member) => {
      const read = (await get(m, "suppliers")).status === 200;
      const write = await post(m, "suppliers", { idempotencyKey: key("sup-matrix"), name: "Synthetic Matrix Yard", kind: "other" });
      expect([201, 403], JSON.stringify(write.body)).toContain(write.status);
      // The Pricebook's own right, from a real outcome: the product route's gate answers 403 before it reads a body, and an empty body is refused (400) after it.
      const gate = await post(m, "pricebook/products", {});
      expect([400, 403], JSON.stringify(gate.body)).toContain(gate.status);
      return { read, write: write.status === 201 && gate.status !== 403, route: write.status === 201 };
    };
    const expectMatches = async (label: string, m: Member) => {
      const book = await get(m, "pricebook");
      const got = await outcome(m);
      if (book.status === 403) {
        // No book to carry the answer (Crew): the routes refuse too.
        expect(got, `${label}: no book, no supplier rights`).toEqual({ read: false, write: false, route: false });
        return got;
      }
      expect(book.status, label).toBe(200);
      expect(book.body.may.suppliers, `${label}: may.suppliers`).toBe(got.write);
      expect(book.body.may.suppliersRead, `${label}: may.suppliersRead`).toBe(got.read);
      // Every product line carries the same answer.
      for (const p of products(book.body)) expect((p.may as { suppliers: boolean }).suppliers, `${label}: product may`).toBe(got.write);
      return got;
    };
    const memberLevel = (m: Member, area: string, level: string) => post(w.ownerA, "permissions/members", { membershipId: m.membershipId, area, level });

    it("every role", async () => {
      const admin = await w.addMember(w.companyA, "owner_admin", "admin-a43s@company-a.test");
      const seen: Record<string, { read: boolean; write: boolean; route: boolean }> = {};
      for (const [label, m] of [["Owner", w.ownerA], ["Admin", admin], ["Project manager", pm], ["Sales", w.estimatorA], ["Sales with Sees internal costs", salesGrant], ["General contractor", gc], ["Crew", w.crewA]] as const) {
        seen[label] = await expectMatches(label, m);
      }
      // The matrix is not all one answer: someone may write and someone may not, someone may read and someone may not.
      const all = Object.values(seen);
      expect(all.some((s) => s.write) && all.some((s) => !s.write)).toBe(true);
      expect(all.some((s) => s.read) && all.some((s) => !s.read)).toBe(true);
      // The General contractor: POST /suppliers answers 201, yet the Pricebook's tab offers him no Add or Edit (permissions.md:107, A43b, open for Carson).
      expect(seen["General contractor"], "General contractor").toEqual({ read: true, write: false, route: true });
      expect(seen.Owner, "Owner").toEqual({ read: true, write: true, route: true });
    });

    it("a stored level lowers or grants the right and the book follows the routes", async () => {
      const person = await w.addMember(w.companyA, "general_contractor", "gc-person-a43s@company-a.test");
      const roleLevel = (area: string, level: string) => post(w.ownerA, "permissions/roles", { role: "general_contractor", area, level });
      expect(await expectMatches("General contractor before", person)).toEqual({ read: true, write: false, route: true });
      // A stored role level below the default removes the right from the General contractor; a stored per-person level adds it back.
      for (const [area, verb] of [["materials", "route"], ["cost", "read"]] as const) {
        const defaultLevel = (await roleLevel(area, "none")).body.defaultLevel as string;
        try {
          const lowered = await expectMatches(`General contractor, ${area} none`, person);
          expect(lowered[verb], `${area} none removes the ${verb}`).toBe(false);
          const added = await memberLevel(person, area, "full");
          expect(added.status, JSON.stringify(added.body)).toBe(201);
          const granted = await expectMatches(`General contractor, ${area} none, person full`, person);
          expect(granted[verb], `a person's full ${area} adds the ${verb} back`).toBe(true);
        } finally {
          await memberLevel(person, area, "removed");
          await roleLevel(area, defaultLevel);
        }
      }
      expect(await expectMatches("General contractor after", person)).toEqual({ read: true, write: false, route: true });
      // A stored per-person Cost read on a Project manager and on Sales: the store accepts it (a Materials grant is refused for both), and the book still equals the routes.
      for (const m of [pm, w.estimatorA]) {
        const set = await memberLevel(m, "cost", "read");
        try {
          expect(set.status, JSON.stringify(set.body)).toBe(201);
          await expectMatches("cost read stored", m);
        } finally {
          if (set.status === 201) await memberLevel(m, "cost", "removed");
        }
      }
    });
  });

  it("a rate with a signed default is restored to the signed value and keeps its history", async () => {
    expect((await put(w.ownerA, "PRC-1", "385.00")).status).toBe(201);
    const back = await w.request(w.ownerA, "POST", "/api/rates/PRC-1/restore", {});
    expect(back.body).toMatchObject({ source: "signed", value: "370.00" });
    const rows = (await w.pool.query("select value_before, value_after from custom_rate where constant_id = 'PRC-1' order by seq")).rows;
    expect(rows).toEqual([{ value_before: "370.00", value_after: "385.00" }, { value_before: "385.00", value_after: null }]);
  });
});
