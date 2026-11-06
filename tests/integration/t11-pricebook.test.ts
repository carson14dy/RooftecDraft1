import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type World } from "./helpers";

// T11's manual pricebook through the API, with the real constants (MAT-4 and MAT-7 unset): a mis-mapped product
// fails to save, a price is dollars text above $0 and never rounded, a re-entry keeps the earlier price and its
// time, a hand flag holds until a newer price, and a missing price is unknown on the draft quote, never $0
// (stale-price fixture, FX05's "floor not checked", FX08's failure shape). Prices here are synthetic.
describe.skipIf(!hasDatabase)("T11: the manual pricebook", () => {
  let w: World;
  const line = (body: { lines: Array<{ key: string; products: any[]; coverageFromConstants?: unknown }> }, key: string) => body.lines.find((l) => l.key === key)!;

  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  it("refuses a mis-mapped product and saves no row (plan :1321)", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "drip_edge", packageUnit: "bundle", name: "Synthetic drip edge" });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/mis-mapped product/);
    expect((await w.pool.query("select count(*)::int as n from product")).rows[0].n).toBe(0);
  });

  it("takes shingle coverage only from MAT-2, and other coverage only with a source", async () => {
    expect((await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "shingles", packageUnit: "bundle", name: "x", coverage: "32.8", coverageSource: "x" })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x", coverage: "100" })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x", coverage: "100.00001", coverageSource: "x" })).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x", coverage: "0", coverageSource: "x" })).status).toBe(400);
  });

  describe("products and prices", () => {
    let shingles: any;
    beforeAll(async () => {
      const key = `product-${randomUUID()}`;
      const body = { recipeLine: "shingles", packageUnit: "bundle", name: "Synthetic Duration bundle", sku: "000123", key };
      const r = await w.request(w.ownerA, "POST", "/api/pricebook/products", body);
      expect(r.status).toBe(201);
      const again = await w.request(w.ownerA, "POST", "/api/pricebook/products", body);
      expect(again.status).toBe(200);
      expect(again.body.id).toBe(r.body.id);
      shingles = r.body;
    });

    it("keeps the SKU as text with its leading zeros, and shows SKU unset when there is none", async () => {
      expect(shingles).toMatchObject({ sku: "000123", skuLabel: "000123", state: "missing", coverage: null, image: null });
      const u = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "underlayment", packageUnit: "roll", name: "Synthetic underlayment", coverage: "1000.0000", coverageSource: "synthetic label" });
      expect(u.status).toBe(201);
      expect(u.body).toMatchObject({ sku: null, skuLabel: "SKU unset", coverage: "1000", coverageSource: "synthetic label" });
    });

    it("refuses a duplicate SKU and a second active product on a line (409)", async () => {
      expect((await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x", sku: "000123" })).status).toBe(409);
      expect((await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "shingles", packageUnit: "bundle", name: "Second shingle" })).status).toBe(409);
    });

    it("refuses a price with a third decimal, of 0, negative or as a number (400)", async () => {
      for (const price of ["42.505", "0", "0.00", "-1.00", 42.5]) {
        const r = await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price, source: "synthetic shelf tag" });
        expect(r.status, String(price)).toBe(400);
      }
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "42.50", source: "x", observedAt: new Date(Date.now() + 3_600_000).toISOString() })).status).toBe(400);
      expect((await w.pool.query("select count(*)::int as n from price_event")).rows[0].n).toBe(0);
    });

    it("enters a price at the configured store; with MAT-7 unset it is freshness unknown, never current", async () => {
      const at = new Date(Date.now() - 2 * 3_600_000).toISOString();
      const r = await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "42.50", source: "synthetic shelf tag", observedAt: at, key: `price-${randomUUID()}` });
      expect(r.status).toBe(201);
      expect(r.body.status).toMatchObject({ state: "freshness-unknown", ageHours: "2", unitPrice: "42.50" });
      expect(r.body.status.reasons.join(" ")).toContain("MAT-7");
      expect(r.body.product.lastGood).toMatchObject({ cents: "4250", price: "42.50", source: "synthetic shelf tag", storeLabel: "Menards Sioux Falls West, 3001 S Shirley Ave", storeRef: null });
      expect(r.body.product.lastAttempt).toBeNull();
    });

    it("keeps the earlier price and its time when a price is re-entered", async () => {
      const before = (await w.request(w.ownerA, "GET", "/api/pricebook")).body;
      const first = line(before, "shingles").products[0].lastGood;
      const r = await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "43.10", source: "synthetic re-entry" });
      expect(r.status).toBe(201);
      expect(r.body.product.lastGood).toMatchObject({ price: "43.10", source: "synthetic re-entry" });
      const history = r.body.product.history;
      expect(history.map((e: { price: string }) => e.price)).toEqual(["43.10", "42.50"]);
      expect(history[1].observedAt).toBe(first.observedAt);
      const { rows } = await w.pool.query("select price_cents::text as c from price_event where product_id = $1 order by seq", [shingles.id]);
      expect(rows.map((x) => x.c)).toEqual(["4250", "4310"]);
    });

    it("holds a hand flag until a newer price: stale, then current-or-unknown again after re-entry", async () => {
      const f = await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/flags`, { kind: "stale", reason: "synthetic: supplier notice" });
      expect(f.status).toBe(201);
      expect(f.body.status.state).toBe("stale");
      expect(f.body.product.flag).toEqual({ kind: "stale", reason: "synthetic: supplier notice" });
      expect((await w.request(w.ownerA, "GET", "/api/pricebook")).body.lines.find((l: { key: string }) => l.key === "shingles").products[0].state).toBe("stale");
      const again = await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "43.10", source: "synthetic re-entry after notice" });
      expect(again.body.status.state).toBe("freshness-unknown");
      expect(again.body.product.flag).toBeNull();
      const u = await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/flags`, { kind: "unavailable", reason: "synthetic: out of stock" });
      expect(u.body.status).toEqual({ state: "unavailable", reason: "synthetic: out of stock" });
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/flags`, { kind: "stale" })).status).toBe(400);
      await w.request(w.ownerA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "43.10", source: "synthetic back in stock" });
    });

    it("edits a product with its revision, and never its recipe line or package unit", async () => {
      const r = await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${shingles.id}`, { name: "Synthetic Duration bundle, renamed", revision: shingles.revision });
      expect(r.status).toBe(200);
      expect(r.body.revision).toBe(shingles.revision + 1);
      expect((await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${shingles.id}`, { name: "Old screen", revision: shingles.revision })).status).toBe(409);
      expect((await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${shingles.id}`, { recipeLine: "starter", revision: r.body.revision })).status).toBe(400);
      expect((await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${shingles.id}`, { coverage: "32.8", coverageSource: "x", revision: r.body.revision })).status).toBe(400);
    });

    it("shows the store from MAT-3, no store ID while MAT-4 is unverified, and the MAT-6 and MAT-7 notices", async () => {
      const r = await w.request(w.ownerA, "GET", "/api/pricebook");
      expect(r.status).toBe(200);
      expect(r.body.store.label).toBe("Menards Sioux Falls West, 3001 S Shirley Ave");
      expect(r.body.store.ref).toBeNull();
      expect(r.body.store.notices.map((n: { constant: string }) => n.constant)).toEqual(["MAT-4", "MAT-6", "MAT-7"]);
      expect(r.body.recipe).toMatchObject({ id: "oc-duration", version: "r1-unvalidated", validated: false });
      expect(r.body.lines.map((l: { key: string }) => l.key)).toEqual(["shingles", "starter", "hip_ridge", "underlayment", "ice_water", "drip_edge", "vents", "pipe_boots", "fasteners"]);
      expect(line(r.body, "shingles").coverageFromConstants).toEqual({ constant: "MAT-2", sqFtPerBundle: "32.8" });
      expect(line(r.body, "starter").products).toEqual([]);
    });
  });

  it("keeps the newer price and its stale flag when an older observation is entered afterwards (review F3)", async () => {
    const hours = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const made = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "hip_ridge", packageUnit: "bundle", name: "Synthetic hip and ridge", coverage: "30", coverageSource: "synthetic label" });
    expect(made.status).toBe(201);
    const id = made.body.id;
    expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${id}/prices`, { price: "120.00", source: "synthetic newer tag", observedAt: hours(1) })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${id}/flags`, { kind: "stale", reason: "synthetic: prices rise Monday" })).body.status.state).toBe("stale");
    const old = await w.request(w.ownerA, "POST", `/api/pricebook/products/${id}/prices`, { price: "100.00", source: "synthetic old shelf tag", observedAt: hours(240) });
    expect(old.status).toBe(201);
    expect(old.body.status).toMatchObject({ state: "stale", ageHours: "1", unitPrice: "120.00" });
    expect(old.body.product.lastGood).toMatchObject({ price: "120.00", source: "synthetic newer tag" });
    expect(old.body.product.flag).toEqual({ kind: "stale", reason: "synthetic: prices rise Monday" });
    // The older observation is kept in the history, newest entry first.
    expect(old.body.product.history.map((e: { kind: string; price: string | null }) => e.price ?? e.kind)).toEqual(["100.00", "marked_stale", "120.00"]);
    // The draft quote prices the line from the same snapshot: still the stale $120.00.
    const roof = await buildRoof(w, w.ownerA, "1430 Backdated Ave", {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" }, counts: { roof_vent: "0", pipe_boot: "0" } }],
      sections: [{ id: "A", structureId: "h", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" }],
    });
    const q = await w.request(w.ownerA, "GET", `/api/projects/${roof.projectId}/draft-quote`);
    expect(q.body.takeoff.lines.find((l: { key: string }) => l.key === "hip_ridge").price).toMatchObject({ state: "stale", unitPrice: "120.00" });
    expect(q.body.warnings.some((x: { code: string; line?: string }) => x.code === "price-stale" && x.line === "hip_ridge")).toBe(true);
    // A price observed after the flag clears it.
    const fresh = await w.request(w.ownerA, "POST", `/api/pricebook/products/${id}/prices`, { price: "121.00", source: "synthetic re-entry" });
    expect(fresh.body.status).toMatchObject({ state: "freshness-unknown", unitPrice: "121.00" });
    expect(fresh.body.product.flag).toBeNull();
  });

  it("leaves a missing price unknown on the draft quote: extended unknown, D and S unknown, floor not checked", async () => {
    const roof = await buildRoof(w, w.ownerA, "1420 Pricebook Ave", {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" }, counts: { roof_vent: "0", pipe_boot: "0" } }],
      sections: [{ id: "A", structureId: "h", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" }],
    });
    const q = await w.request(w.ownerA, "GET", `/api/projects/${roof.projectId}/draft-quote`);
    expect(q.status).toBe(200);
    const starter = q.body.takeoff.lines.find((l: { key: string }) => l.key === "starter");
    expect(starter.product).toBeNull();
    expect(starter.extended.known).toBe(false);
    expect(starter.extended.reason).toMatch(/no Starter product/);
    expect(q.body.directCost.value.known).toBe(false);
    expect(q.body.costDerived.total.known).toBe(false);
    expect(q.body.floor.cash).toEqual({ known: true, value: "floor not checked" });
    expect(q.body.warnings.some((x: { code: string; constant: string }) => x.code === "floor-not-checked" && x.constant === "PRC-7")).toBe(true);
    expect(q.body.warnings.some((x: { code: string; line: string }) => x.code === "product-missing" && x.line === "starter")).toBe(true);
    // A priced product carries the store warning while MAT-4 is unverified.
    expect(q.body.warnings.some((x: { code: string }) => x.code === "store-unverified")).toBe(true);
    expect(JSON.stringify(q.body.takeoff)).not.toMatch(/"extended":\{"known":true,"value":"0\.00"\}/);
  });

  it("is Owner/Admin to manage, readable by the Estimator without prices; Crew 403; company B 404", async () => {
    const p = (await w.request(w.ownerA, "GET", "/api/pricebook")).body;
    const shingles = line(p, "shingles").products[0];
    for (const [method, path, body] of [
      ["GET", "/api/pricebook"],
      ["POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x" }],
      ["PATCH", `/api/pricebook/products/${shingles.id}`, { name: "x", revision: shingles.revision }],
      ["POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "1.00", source: "x" }],
      ["POST", `/api/pricebook/products/${shingles.id}/flags`, { kind: "stale", reason: "x" }],
    ] as const) {
      expect((await w.request(w.crewA, method, path, body)).status, `crew ${method} ${path}`).toBe(403);
    }
    for (const [method, path, body] of [
      ["PATCH", `/api/pricebook/products/${shingles.id}`, { name: "x", revision: shingles.revision }],
      ["POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "1.00", source: "x" }],
      ["POST", `/api/pricebook/products/${shingles.id}/flags`, { kind: "stale", reason: "x" }],
    ] as const) {
      expect((await w.request(w.ownerB, method, path, body)).status, `B ${method} ${path}`).toBe(404);
    }
    expect(line((await w.request(w.ownerB, "GET", "/api/pricebook")).body, "shingles").products).toEqual([]);
    const est = await w.request(w.estimatorA, "GET", "/api/pricebook");
    expect(est.status).toBe(200);
    const seen = line(est.body, "shingles").products[0];
    expect(seen.state).toBe("freshness-unknown");
    expect(seen).not.toHaveProperty("lastGood");
    expect(seen).not.toHaveProperty("history");
    expect(JSON.stringify(est.body)).not.toMatch(/43\.10|4310|42\.50|4250|out of stock|supplier notice/);
    expect((await w.request(w.estimatorA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "1.00", source: "x" })).status).toBe(403);
  });
});
