import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import { settingsFromConstants } from "@rooftec/domain/server";
import express from "express";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Actor } from "../../server/authorize";
import { withTenant } from "../../server/db";
import { registerPricebookRoutes } from "../../server/pricebook";
import { buildRoof, createWorld, hasDatabase, jsonWithoutIds, newProject, type World } from "./helpers";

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
    expect(jsonWithoutIds(est.body)).not.toMatch(/43\.10|4310|42\.50|4250|out of stock|supplier notice/);
    expect((await w.request(w.estimatorA, "POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "1.00", source: "x" })).status).toBe(403);
  });

  describe("review fixes", () => {
    const product = (body: Record<string, unknown>) => w.request(w.ownerA, "POST", "/api/pricebook/products", body);
    const price = (id: string, body: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/pricebook/products/${id}/prices`, body);
    const patch = (id: string, body: Record<string, unknown>) => w.request(w.ownerA, "PATCH", `/api/pricebook/products/${id}`, body);
    const lineProducts = async (key: string) => line((await w.request(w.ownerA, "GET", "/api/pricebook")).body, key).products;
    const roofSpec = {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "1200", rake: "2400", hip: "0", ridge: "0", valley: "0" }, counts: { roof_vent: "0", pipe_boot: "0" } }],
      sections: [{ id: "A", structureId: "h", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" }],
    };

    it("keeps a priced product's SKU and coverage, so its price never moves to another package; deactivate and add instead (F4, F18)", async () => {
      const made = await product({ recipeLine: "starter", packageUnit: "bundle", name: "Synthetic starter A 33 LF", sku: "AAA-1", coverage: "33", coverageSource: "synthetic label A" });
      expect(made.status).toBe(201);
      const a = made.body;
      expect((await price(a.id, { price: "40.00", source: "synthetic shelf tag for AAA-1" })).status).toBe(201);
      const rev = (await lineProducts("starter")).find((p: { id: string }) => p.id === a.id).revision;
      for (const change of [{ sku: "BBB-2" }, { sku: null }, { coverage: "100", coverageSource: "synthetic label B" }, { coverage: null }, { sku: "BBB-2", name: "Synthetic starter B 100 LF", coverage: "100", coverageSource: "synthetic label B" }]) {
        const r = await patch(a.id, { ...change, revision: rev });
        expect(r.status, JSON.stringify(change)).toBe(400);
        expect(r.body.message).toMatch(/deactivate it and add a new product/);
      }
      const kept = (await lineProducts("starter")).find((p: { id: string }) => p.id === a.id);
      expect(kept).toMatchObject({ sku: "AAA-1", coverage: "33", unitPrice: "40.00", lastGood: { source: "synthetic shelf tag for AAA-1" } });
      // The Edit product form sends every field back; unchanged values (coverage as "33.0") still save.
      const same = await patch(a.id, { name: "Synthetic starter A, renamed", sku: "AAA-1", coverage: "33.0", coverageSource: "synthetic label A, page 2", active: true, revision: rev });
      expect(same.status).toBe(200);
      expect(same.body).toMatchObject({ sku: "AAA-1", coverage: "33", coverageSource: "synthetic label A, page 2" });
      // The advice works: retire it, then add the new package under the same SKU. Its prices stay on the old row.
      expect((await patch(a.id, { active: false, revision: same.body.revision })).status).toBe(200);
      const b = await product({ recipeLine: "starter", packageUnit: "bundle", name: "Synthetic starter A 100 LF", sku: "AAA-1", coverage: "100", coverageSource: "synthetic label B" });
      expect(b.status).toBe(201);
      expect(b.body).toMatchObject({ sku: "AAA-1", coverage: "100", state: "missing" });
      expect(b.body).not.toHaveProperty("unitPrice");
      const q = await w.request(w.ownerA, "GET", `/api/projects/${(await buildRoof(w, w.ownerA, "1440 Repackaged Ave", roofSpec)).projectId}/draft-quote`);
      const starter = q.body.takeoff.lines.find((l: { key: string }) => l.key === "starter");
      expect(starter.product).toMatchObject({ productId: b.body.id, coverage: "100" });
      expect(starter.extended.known).toBe(false);
      expect(starter.price).toEqual({ state: "missing" });
      // Two active products never share a SKU: bringing the old one back is refused while the new one is active.
      const old = (await lineProducts("starter")).find((p: { id: string }) => p.id === a.id);
      expect((await patch(a.id, { active: true, revision: old.revision })).status).toBe(409);
      expect((await product({ recipeLine: "vents", packageUnit: "each", name: "Synthetic vent", sku: "AAA-1", coverage: "1", coverageSource: "x" })).status).toBe(409);
    });

    it("lets an unset SKU or coverage be filled in on a priced product (F4)", async () => {
      const made = await product({ recipeLine: "ice_water", packageUnit: "roll", name: "Synthetic ice and water" });
      expect((await price(made.body.id, { price: "88.00", source: "synthetic shelf tag" })).status).toBe(201);
      const filled = await patch(made.body.id, { sku: "IW-66", coverage: "66", coverageSource: "synthetic label", revision: made.body.revision });
      expect(filled.status).toBe(200);
      expect(filled.body).toMatchObject({ sku: "IW-66", coverage: "66", unitPrice: "88.00" });
    });

    it("replays a price or flag key once, and refuses the key for any other event (F30, invariant 4)", async () => {
      const v = (await product({ recipeLine: "vents", packageUnit: "each", name: "Synthetic box vent", coverage: "1", coverageSource: "synthetic: one per vent" })).body;
      const other = (await product({ recipeLine: "pipe_boots", packageUnit: "each", name: "Synthetic pipe boot", coverage: "1", coverageSource: "synthetic: one per boot" })).body;
      const at = new Date(Date.now() - 3_600_000).toISOString();
      const pk = `price-${randomUUID()}`;
      const body = { price: "21.37", source: "synthetic shelf tag", observedAt: at, key: pk };
      const first = await price(v.id, body);
      const again = await price(v.id, body);
      expect([first.status, again.status]).toEqual([201, 200]);
      expect(again.body.product.history.map((e: { id: string }) => e.id)).toEqual(first.body.product.history.map((e: { id: string }) => e.id));
      for (const [path, reused] of [
        [`/api/pricebook/products/${v.id}/prices`, { ...body, price: "21.38" }],
        [`/api/pricebook/products/${v.id}/prices`, { ...body, observedAt: new Date(Date.now() - 7_200_000).toISOString() }],
        [`/api/pricebook/products/${v.id}/prices`, { ...body, source: "synthetic receipt" }],
        [`/api/pricebook/products/${other.id}/prices`, body],
        [`/api/pricebook/products/${v.id}/flags`, { kind: "stale", reason: "synthetic", key: pk }],
      ] as const) {
        const r = await w.request(w.ownerA, "POST", path, reused);
        expect(r.status, `${path} ${JSON.stringify(reused)}`).toBe(409);
        expect(r.body.error).toBe("key_reused");
      }
      const fk = `flag-${randomUUID()}`;
      const flag = { kind: "stale", reason: "synthetic: notice", key: fk };
      const f1 = await w.request(w.ownerA, "POST", `/api/pricebook/products/${v.id}/flags`, flag);
      const f2 = await w.request(w.ownerA, "POST", `/api/pricebook/products/${v.id}/flags`, flag);
      expect([f1.status, f2.status]).toEqual([201, 200]);
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${v.id}/flags`, { ...flag, kind: "unavailable" })).status).toBe(409);
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${v.id}/flags`, { ...flag, reason: "synthetic: other" })).status).toBe(409);
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${v.id}/prices`, { price: "21.37", source: "x", key: fk })).status).toBe(409);
      // Company B may use the same key for its own event.
      const bp = (await w.request(w.ownerB, "POST", "/api/pricebook/products", { recipeLine: "vents", packageUnit: "each", name: "B vent", coverage: "1", coverageSource: "x" })).body;
      expect((await w.request(w.ownerB, "POST", `/api/pricebook/products/${bp.id}/prices`, body)).status).toBe(201);
      const { rows } = await w.pool.query("select kind, count(*)::int as n from price_event where product_id = $1 group by kind order by kind", [v.id]);
      expect(rows).toEqual([
        { kind: "observed", n: 1 },
        { kind: "marked_stale", n: 1 },
      ]);
    });

    it("refuses a product key reused with another name, SKU or coverage (F30)", async () => {
      const key = `product-${randomUUID()}`;
      const body = { recipeLine: "fasteners", packageUnit: "box", name: "Synthetic coil nails", sku: "NAIL-1", coverage: "2750", coverageSource: "synthetic label", key };
      expect((await product(body)).status).toBe(201);
      expect((await product(body)).status).toBe(200);
      for (const change of [{ name: "Synthetic coil nails 2" }, { coverage: "2750.5" }, { sku: "NAIL-2" }, { coverageSource: "other label" }]) {
        const r = await product({ ...body, ...change });
        expect(r.status, JSON.stringify(change)).toBe(409);
        expect(r.body.error).toBe("key_reused");
      }
      expect((await product({ ...body, coverage: "2750.0000" })).status).toBe(200);
    });

    it("makes one row for six concurrent creates with one key, on every T11 create route (F30)", async () => {
      const six = async (path: string, body: Record<string, unknown>, member = w.ownerA) => {
        const rs = await Promise.all(Array.from({ length: 6 }, () => w.request(member, "POST", path, body)));
        expect(rs.map((r) => r.status).sort(), path).toEqual([200, 200, 200, 200, 200, 201]);
        const ids = new Set(rs.map((r) => r.body.id ?? r.body.measurement?.id ?? r.body.product?.history?.[0]?.id));
        expect(ids.size, path).toBe(1);
        return rs.find((r) => r.status === 201)!.body;
      };
      const { projectId, propertyId } = await newProject(w, w.ownerA, "1450 Concurrent Ave");
      const st = await six(`/api/properties/${propertyId}/structures`, { name: "House", key: `st-${randomUUID()}` });
      const sec = await six(`/api/structures/${st.id}/sections`, { name: "A", pitch: "6.00", key: `sec-${randomUUID()}` });
      await six(`/api/projects/${projectId}/measurements`, { sectionId: sec.id, kind: "roof_area", value: "2500", method: "sloped_area_on_roof", source: "synthetic tape", key: `m-${randomUUID()}` });
      const bp = await six("/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "B starter", key: `p-${randomUUID()}` }, w.ownerB);
      await six(`/api/pricebook/products/${bp.id}/prices`, { price: "39.13", source: "synthetic shelf tag", key: `pr-${randomUUID()}` }, w.ownerB);
      expect((await w.pool.query("select count(*)::int as n from measurement where section_id = $1", [sec.id])).rows[0].n).toBe(1);
      expect((await w.pool.query("select count(*)::int as n from price_event where product_id = $1", [bp.id])).rows[0].n).toBe(1);
    });

    it("never prices the draft quote from a deactivated product (F33)", async () => {
      const old = (await product({ recipeLine: "drip_edge", packageUnit: "piece", name: "Synthetic drip edge, old", coverage: "10", coverageSource: "synthetic label" })).body;
      expect((await price(old.id, { price: "7.11", source: "synthetic old tag" })).status).toBe(201);
      const current = (await lineProducts("drip_edge")).find((p: { id: string }) => p.id === old.id);
      expect((await patch(old.id, { active: false, revision: current.revision })).status).toBe(200);
      const replacement = (await product({ recipeLine: "drip_edge", packageUnit: "piece", name: "Synthetic drip edge, new", coverage: "10", coverageSource: "synthetic label" })).body;
      expect((await price(replacement.id, { price: "9.37", source: "synthetic new tag" })).status).toBe(201);
      const q = await w.request(w.ownerA, "GET", `/api/projects/${(await buildRoof(w, w.ownerA, "1460 Retired Ave", roofSpec)).projectId}/draft-quote`);
      const drip = q.body.takeoff.lines.find((l: { key: string }) => l.key === "drip_edge");
      expect(drip.product.productId).toBe(replacement.id);
      expect(drip.price).toMatchObject({ unitPrice: "9.37" });
    });

    it("refuses an out-of-range price, observed time or revision with 400, not 500 (F12)", async () => {
      const p = (await lineProducts("drip_edge")).find((x: { active: boolean }) => x.active);
      for (const body of [{ price: "99999999999999999", source: "x" }, { price: "92233720368547758.08", source: "x" }, { price: "1.00", source: "x", observedAt: "-000001-01-01T00:00:00Z" }, { price: "1.00", source: "x", observedAt: "0000-01-01T00:00:00Z" }]) {
        const r = await price(p.id, body);
        expect(r.status, JSON.stringify(body)).toBe(400);
        expect(r.body.message, JSON.stringify(body)).toMatch(/price|observedAt/);
      }
      const r = await patch(p.id, { name: "x", revision: 2147483648 });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/revision/);
    });

    it("shows no event seq, and numbers the export's events within the company, so other companies' activity never shows (F14)", async () => {
      const a = (await lineProducts("underlayment")).find((x: { active: boolean }) => x.active);
      expect((await price(a.id, { price: "101.13", source: "synthetic A1" })).status).toBe(201);
      const bp = (await w.request(w.ownerB, "POST", "/api/pricebook/products", { recipeLine: "underlayment", packageUnit: "roll", name: "B underlayment" })).body;
      for (const n of [1, 2, 3]) await w.request(w.ownerB, "POST", `/api/pricebook/products/${bp.id}/prices`, { price: `10${n}.00`, source: "synthetic B" });
      const last = await price(a.id, { price: "101.17", source: "synthetic A2" });
      for (const e of last.body.product.history) expect(e).not.toHaveProperty("seq");
      expect(JSON.stringify((await w.request(w.ownerA, "GET", "/api/pricebook")).body)).not.toMatch(/"seq"/);
      const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(res.status).toBe(200);
      const csv = strFromU8(unzipSync(new Uint8Array(await res.arrayBuffer()))["csv/price_event.csv"]!).trim().split("\r\n");
      const seqAt = csv[0]!.split(",").indexOf("seq");
      const seqs = csv.slice(1).map((l) => Number(l.split(",")[seqAt]));
      expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    });

    it("refuses a manager without cost.read the prices and flags routes, so no price is sent or written (F15; A14 review round 1, plan 1.4c rule 3)", async () => {
      // Before A14's round 1 this actor (pricebook.manage without cost.read) was built through the route seam and the response left prices out. The
      // routes now refuse it: you change only a price your role can see.
      const actor: Actor = { userId: w.estimatorA.userId, companyId: w.companyA, membershipId: w.estimatorA.membershipId, role: "estimator", readinessGrant: false, internalCostGrant: false, historyConfirmGrant: false };
      const router = express.Router();
      router.use(express.json());
      registerPricebookRoutes(
        router,
        (_action, handler) => async (req, res, next) => {
          try {
            const out = await withTenant(w.pool, { companyId: actor.companyId, userId: actor.userId }, (c) => handler(req, actor, c));
            res.status(out.status ?? 200).json(out.body);
          } catch (error) {
            next(error);
          }
        },
        { settings: settingsFromConstants() },
      );
      const app = express().use("/api", router);
      const listener = app.listen(0);
      await new Promise<void>((resolve) => listener.once("listening", () => resolve()));
      try {
        const base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
        const p = (await lineProducts("drip_edge")).find((x: { active: boolean }) => x.active);
        const post = async (path: string, body: unknown) => {
          const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
          return { status: res.status, body: (await res.text()) as any };
        };
        const r = await post(`/api/pricebook/products/${p.id}/prices`, { price: "9.71", source: "synthetic seam tag" });
        expect(r.status).toBe(403);
        const f = await post(`/api/pricebook/products/${p.id}/flags`, { kind: "stale", reason: "synthetic seam notice" });
        expect(f.status).toBe(403);
        const { rows } = await w.pool.query("select count(*)::int as n from price_event where product_id = $1 and (source = 'synthetic seam tag' or reason = 'synthetic seam notice')", [p.id]);
        expect(rows[0].n).toBe(0);
      } finally {
        await new Promise<void>((resolve) => listener.close(() => resolve()));
      }
    });
  });
});
