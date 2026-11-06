import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type EngineSettings, percent, settingsFromConstants } from "@rooftec/domain/server";

import { buildRoof, type BuiltRoof, createWorld, hasDatabase, keysOf, type RoofSpec, type World } from "./helpers";

// The draft quote through the app (T11, P03 evidence): FX03–FX05 with the real constants, and with synthetic
// settings where a fixture needs a value the constants page leaves unset (QTY-3, PRC-5, PRC-6, MAT-7); FX06 on
// draft quotes; the hip-plus-dormer case; the stale-price states. Synthetic settings reach the app only through
// createWorld({ engineSettings }) with a "synthetic-" version (D9). Prices are synthetic.

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../fixtures/golden/${name}`, import.meta.url), "utf8")) as T;
const real = settingsFromConstants();

type Pitch = { kind: "exact"; rise: string } | { kind: "unknown" } | { kind: "range"; low: string; high: string; highInclusive: boolean };
const pitchOf = (p: Pitch): RoofSpec["sections"][number]["pitch"] =>
  p.kind === "exact" ? p.rise : p.kind === "unknown" ? null : { low: p.low, high: p.high, highInclusive: p.highInclusive };
/** "25.00" squares as whole sq ft: "2500". */
const sqFt = (squares: string) => String(BigInt(squares.replace(".", "")));

const ZERO_EDGES = { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" };
const ZERO_COUNTS = { roof_vent: "0", pipe_boot: "0" };

/** One asphalt, one-layer section at the given squares and pitch, with every edge and count measured as 0. */
function oneSection(squares: string, pitch: RoofSpec["sections"][number]["pitch"]): RoofSpec {
  return {
    structures: [{ id: "h", name: "House", kind: "house", edges: ZERO_EDGES, counts: ZERO_COUNTS }],
    sections: [{ id: "A", structureId: "h", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch, roofSqFt: sqFt(squares) }],
  };
}

let address = 100;
const nextAddress = () => `${(address += 2)} Draft Quote Ave`;

async function quote(w: World, built: BuiltRoof, m = w.ownerA) {
  const r = await w.request(m, "GET", `/api/projects/${built.projectId}/draft-quote`);
  expect(r.status).toBe(200);
  return r.body;
}

describe.skipIf(!hasDatabase)("T11: the draft quote through the app", () => {
  describe("with the real constants (0.5)", () => {
    let w: World;
    beforeAll(async () => {
      w = await createWorld();
    });
    afterAll(async () => w?.close());

    it("matches all nine FX04 cases (labor by pitch, LAB-1 to LAB-3, LAB-4 unset)", async () => {
      const fx04 = fixture<{ cases: Array<{ name: string; sections: Array<{ id: string; squares: string; pitch: Pitch }>; expectKnownTotal: string; expectComplete: boolean }> }>("fx04-pitch.json");
      expect(fx04.cases).toHaveLength(9);
      for (const c of fx04.cases) {
        const built = await buildRoof(w, w.ownerA, nextAddress(), {
          structures: [{ id: "h", name: "House", kind: "house" }],
          sections: c.sections.map((s) => ({ id: s.id, structureId: "h", name: s.id, system: "asphalt_shingle", stories: 1, layers: 1, pitch: pitchOf(s.pitch), roofSqFt: sqFt(s.squares) })),
        });
        const q = await quote(w, built);
        expect(q.labor.knownTotal, c.name).toBe(c.expectKnownTotal);
        expect(q.labor.complete, c.name).toBe(c.expectComplete);
        expect(q.labor.total.known, c.name).toBe(c.expectComplete);
      }
    });

    it("prices FX05's direct-rate bases, and leaves cost-derived unknown with the floor not checked", async () => {
      const fx05 = fixture<{ directRate: Array<{ basis: "cash" | "insurance"; billableSquares: string; pitch: Pitch; expectBaseSubtotal: string; expectTotal: string }> }>("fx05-pricing.json");
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection(fx05.directRate[0]!.billableSquares, pitchOf(fx05.directRate[0]!.pitch)));
      const q = await quote(w, built);
      for (const d of fx05.directRate) {
        expect(q.directRate[d.basis].baseKnownPart).toBe(d.expectBaseSubtotal);
        expect(q.directRate[d.basis].total).toEqual({ known: true, value: d.expectTotal });
      }
      expect(q.costDerived.total.known).toBe(false);
      expect(q.costDerived.overhead).toEqual({ known: false, reason: "unset (PRC-5)" });
      expect(q.floor.cash).toEqual({ known: true, value: "floor not checked" });
      expect(q.floor.costDerived.known).toBe(false);
      expect(q.constantsVersion).toBe("0.5");
      expect(q.recipe).toEqual({ id: "oc-duration", version: "r1-unvalidated", validated: false });
    });

    it("gives FX03's labor and billable squares, with the shingles unknown while QTY-3 is unset", async () => {
      const fx03 = fixture<{ netSquares: string; expectLaborSquares: string; expectBillableSquares: string }>("fx03-quantities.json");
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection(fx03.netSquares, "6.00"));
      // A priced shingle with MAT-7 unset: freshness unknown, never current.
      const p = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "shingles", packageUnit: "bundle", name: "Synthetic Duration bundle" });
      await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/prices`, { price: "41.17", source: "synthetic shelf tag" });
      const q = await quote(w, built);
      expect(q.laborSquares.total).toEqual({ known: true, value: fx03.expectLaborSquares });
      expect(q.directRate.billableSquares.total).toEqual({ known: true, value: fx03.expectBillableSquares });
      const shingles = q.takeoff.lines.find((l: { key: string }) => l.key === "shingles");
      expect(shingles.quantity.known).toBe(false);
      expect(shingles.quantity.reason).toContain("QTY-3");
      expect(shingles.price).toMatchObject({ state: "freshness-unknown", unitPrice: "41.17" });
      expect(shingles.extended.known).toBe(false);
      expect(q.warnings.some((x: { code: string; constant: string }) => x.code === "waste-unset" && x.constant === "QTY-3")).toBe(true);
      expect(q.warnings.some((x: { code: string; constant: string }) => x.code === "price-freshness-unknown" && x.constant === "MAT-7")).toBe(true);
    });

    describe("FX06 on draft quotes: the garage is not measured and one pitch is uncertain", () => {
      type Fx06 = {
        structures: RoofSpec["structures"];
        sections: Array<Omit<RoofSpec["sections"][number], "pitch"> & { pitch: string | { low: string; high: string; highInclusive: boolean } | null }>;
        expect: { laborKnownTotal: string; laborComplete: boolean; cashBaseKnownPart: string; insuranceBaseKnownPart: string; directRateTotalKnown: boolean; complete: boolean; shinglesKnown: boolean; shinglesReasonContains: string; noKeyMatching: string; warnings: Array<{ code: string; sectionId?: string; structureId?: string; constant?: string; messageContains?: string }> };
        variants: Array<{ sectionId: string; pitch: null; expect: Fx06["expect"] }>;
      };
      const fx06 = fixture<Fx06>("fx06-warning-only.json");

      const check = (q: any, built: BuiltRoof, e: Fx06["expect"]) => {
        expect(q.labor.knownTotal).toBe(e.laborKnownTotal);
        expect(q.labor.complete).toBe(e.laborComplete);
        expect(q.directRate.cash.baseKnownPart).toBe(e.cashBaseKnownPart);
        expect(q.directRate.insurance.baseKnownPart).toBe(e.insuranceBaseKnownPart);
        expect(q.directRate.cash.total.known).toBe(e.directRateTotalKnown);
        for (const x of e.warnings) {
          const found = q.warnings.filter(
            (wn: { code: string; sectionId?: string; structureId?: string; constant: string | null; message: string }) =>
              wn.code === x.code &&
              (x.sectionId === undefined || wn.sectionId === built.sections[x.sectionId]) &&
              (x.structureId === undefined || wn.structureId === built.structures[x.structureId]) &&
              (x.constant === undefined || wn.constant === x.constant) &&
              (x.messageContains === undefined || wn.message.includes(x.messageContains)),
          );
          expect(found.length, JSON.stringify(x)).toBeGreaterThan(0);
        }
      };

      it("answers 200 with known parts, incomplete totals and every warning, none needing acknowledgment", async () => {
        const built = await buildRoof(w, w.ownerA, nextAddress(), fx06 as unknown as RoofSpec);
        const q = await quote(w, built);
        check(q, built, fx06.expect);
        expect(q.complete).toBe(fx06.expect.complete);
        const shingles = q.takeoff.lines.find((l: { key: string }) => l.key === "shingles");
        expect(shingles.quantity.known).toBe(fx06.expect.shinglesKnown);
        expect(shingles.quantity.reason).toContain(fx06.expect.shinglesReasonContains);
        // No acknowledgment anywhere: the fixture's pattern, matched against each word of a camelCase key
        // ("acknowledgedAt", "dismissed"), so a product's packageUnit is not mistaken for one.
        const noKey = new RegExp(`^(${fx06.expect.noKeyMatching})`, "i");
        expect([...keysOf(q)].filter((k) => k.split(/(?=[A-Z])/).some((word) => noKey.test(word)))).toEqual([]);
        expect(noKey.test("acknowledgedAt") && noKey.test("dismissed")).toBe(true);
      });

      it("keeps the same warnings on every read, and has no acknowledge route", async () => {
        const built = await buildRoof(w, w.ownerA, nextAddress(), fx06 as unknown as RoofSpec);
        const reads = [await quote(w, built), await quote(w, built), await quote(w, built)];
        expect(reads[1].warnings).toEqual(reads[0].warnings);
        expect(reads[2].warnings).toEqual(reads[0].warnings);
        expect(reads[0].warnings.length).toBeGreaterThan(4);
        const ack = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/draft-quote/warnings/ack`, {});
        expect(ack.status).toBe(404);
        expect((await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/warnings/ack`, {})).status).toBe(404);
      });

      it("gives the same totals with pitch-unknown when B's pitch is not recorded", async () => {
        const v = fx06.variants[0]!;
        const spec = { ...fx06, sections: fx06.sections.map((s) => (s.id === v.sectionId ? { ...s, pitch: v.pitch } : s)) } as unknown as RoofSpec;
        const built = await buildRoof(w, w.ownerA, nextAddress(), spec);
        check(await quote(w, built), built, v.expect);
      });
    });

    it("prices the hip-plus-dormer case exactly as the domain fixture says", async () => {
      type Hip = RoofSpec & {
        expect: {
          pricedSections: string[];
          workNotIncluded: Array<{ sectionId: string; reason: string }>;
          areas: Record<string, { squares: string; method: string; exactSqFt: string | null }>;
          slopeFactors: Record<string, string>;
          labor: { knownTotal: string; complete: boolean; lines: Record<string, string | null>; unknownReasonContains: string };
          directRate: { billableSquares: string; cashBaseKnownPart: string; insuranceBaseKnownPart: string; totalKnown: boolean };
          warnings: Array<{ code: string; sectionId: string; constant: string | null }>;
        };
      };
      const hip = fixture<Hip>("hip-dormer.json");
      const built = await buildRoof(w, w.ownerA, nextAddress(), hip);
      const q = await quote(w, built);
      const byFixture = (id: string) => q.sections.find((s: { id: string }) => s.id === built.sections[id]);
      expect(q.sections.filter((s: any) => s.customer?.cash.base.known).map((s: { id: string }) => s.id)).toEqual(hip.expect.pricedSections.map((id) => built.sections[id]));
      expect(q.workNotIncluded).toEqual(hip.expect.workNotIncluded.map((x) => ({ sectionId: built.sections[x.sectionId], name: hip.sections.find((s) => s.id === x.sectionId)!.name, reason: x.reason })));
      for (const [id, a] of Object.entries(hip.expect.areas)) {
        expect(byFixture(id).area, id).toEqual({ squares: { known: true, value: a.squares }, method: a.method, exactSqFt: a.exactSqFt });
      }
      for (const [id, f] of Object.entries(hip.expect.slopeFactors)) expect(byFixture(id).slopeFactor, id).toEqual({ known: true, value: f });
      expect(q.labor.knownTotal).toBe(hip.expect.labor.knownTotal);
      expect(q.labor.complete).toBe(hip.expect.labor.complete);
      for (const [id, amount] of Object.entries(hip.expect.labor.lines)) {
        const l = byFixture(id).labor;
        if (amount === null) {
          expect(l.known, id).toBe(false);
          expect(l.reason, id).toContain(hip.expect.labor.unknownReasonContains);
        } else expect(l, id).toEqual({ known: true, value: amount });
      }
      expect(q.directRate.billableSquares.knownPart).toBe(hip.expect.directRate.billableSquares);
      expect(q.directRate.cash.baseKnownPart).toBe(hip.expect.directRate.cashBaseKnownPart);
      expect(q.directRate.insurance.baseKnownPart).toBe(hip.expect.directRate.insuranceBaseKnownPart);
      expect(q.directRate.cash.total.known).toBe(hip.expect.directRate.totalKnown);
      for (const x of hip.expect.warnings) {
        expect(
          q.warnings.some((wn: { code: string; sectionId?: string; constant: string | null }) => wn.code === x.code && wn.sectionId === built.sections[x.sectionId] && wn.constant === x.constant),
          JSON.stringify(x),
        ).toBe(true);
      }
    });
  });

  describe("with synthetic-fx03 settings (waste 10%)", () => {
    let w: World;
    const settings: EngineSettings = { ...real, version: "synthetic-fx03", waste: percent("10") };
    beforeAll(async () => {
      w = await createWorld({ engineSettings: settings });
    });
    afterAll(async () => w?.close());

    it("orders 84 bundles, never 83: exact 83.84, 27.50 material squares, labor and billable squares stay 25.00", async () => {
      const fx03 = fixture<{ netSquares: string; expectMaterialSquares: string; lines: Array<{ expectExactUnits: string; expectUnits: string }>; durationNeverReturns: string }>("fx03-quantities.json");
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection(fx03.netSquares, "6.00"));
      const q = await quote(w, built);
      const shingles = q.takeoff.lines.find((l: { key: string }) => l.key === "shingles");
      expect(shingles.quantity).toMatchObject({ known: true, value: { units: fx03.lines[0]!.expectUnits, exactUnits: fx03.lines[0]!.expectExactUnits, withWaste: fx03.expectMaterialSquares } });
      expect(shingles.quantity.value.units).not.toBe(fx03.durationNeverReturns);
      expect(q.laborSquares.total.value).toBe("25.00");
      expect(q.directRate.billableSquares.total.value).toBe("25.00");
      expect(q.constantsVersion).toBe("synthetic-fx03");
      expect(shingles.provenance.constantsVersion).toBe("synthetic-fx03");
    });
  });

  describe("with the synthetic-fx05 pricebook and settings (waste 10%, h 10%, m 20%)", () => {
    let w: World;
    let built: BuiltRoof;
    const settings: EngineSettings = { ...real, version: "synthetic-fx05", waste: percent("10"), overhead: percent("10"), margin: percent("20") };
    // The T11 plan's synthetic FX05 pricebook: test-only values, never a setting or a real price.
    const PRODUCTS = [
      { recipeLine: "shingles", packageUnit: "bundle", price: "75.00" },
      { recipeLine: "underlayment", packageUnit: "roll", coverage: "1000", price: "100.00" },
      { recipeLine: "fasteners", packageUnit: "box", coverage: "2750", price: "900.00" },
      { recipeLine: "starter", packageUnit: "bundle", coverage: "100", price: "40.00" },
      { recipeLine: "hip_ridge", packageUnit: "bundle", coverage: "30", price: "50.00" },
      { recipeLine: "ice_water", packageUnit: "roll", coverage: "66", price: "90.00" },
      { recipeLine: "drip_edge", packageUnit: "piece", coverage: "10", price: "8.00" },
      { recipeLine: "vents", packageUnit: "each", coverage: "1", price: "20.00" },
      { recipeLine: "pipe_boots", packageUnit: "each", coverage: "1", price: "15.00" },
    ];
    const ids: Record<string, string> = {};
    beforeAll(async () => {
      w = await createWorld({ engineSettings: settings });
      for (const p of PRODUCTS) {
        const r = await w.request(w.ownerA, "POST", "/api/pricebook/products", {
          recipeLine: p.recipeLine,
          packageUnit: p.packageUnit,
          name: `Synthetic ${p.recipeLine}`,
          ...(p.coverage ? { coverage: p.coverage, coverageSource: "synthetic test value" } : {}),
        });
        expect(r.status, p.recipeLine).toBe(201);
        ids[p.recipeLine] = r.body.id;
        expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${r.body.id}/prices`, { price: p.price, source: "synthetic test price" })).status).toBe(201);
      }
      built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("25.00", "6.00"));
    });
    afterAll(async () => w?.close());

    it("gives D = $10,000.00 and S = $13,750.00, read from fx05-pricing.json, kept apart from direct-rate (PRC-4)", async () => {
      const fx05 = fixture<{ costDerived: Array<{ directCost: string; expectTotal: string }>; directRate: Array<{ basis: "cash" | "insurance"; expectTotal: string }> }>("fx05-pricing.json");
      const q = await quote(w, built);
      expect(q.labor.total).toEqual({ known: true, value: "2500.00" });
      expect(q.materials.total).toEqual({ known: true, value: "7500.00" });
      expect(q.directCost.value).toEqual({ known: true, value: fx05.costDerived[0]!.directCost });
      expect(q.costDerived.total).toEqual({ known: true, value: fx05.costDerived[0]!.expectTotal });
      for (const d of fx05.directRate) expect(q.directRate[d.basis].total).toEqual({ known: true, value: d.expectTotal });
      const units = Object.fromEntries(q.takeoff.lines.map((l: { key: string; quantity: { value: { units: string } } }) => [l.key, l.quantity.value.units]));
      expect(units).toEqual({ shingles: "84", starter: "0", hip_ridge: "0", underlayment: "3", ice_water: "0", drip_edge: "0", vents: "0", pipe_boots: "0", fasteners: "1" });
      expect(q.takeoff.lines.find((l: { key: string }) => l.key === "starter").extended).toEqual({ known: true, value: "0.00" });
      expect(q.complete).toBe(true);
    });

    it("makes D and S unknown when one price is taken away (marked unavailable), never $0", async () => {
      expect((await w.request(w.ownerA, "POST", `/api/pricebook/products/${ids.pipe_boots}/flags`, { kind: "unavailable", reason: "synthetic: discontinued" })).status).toBe(201);
      const q = await quote(w, built);
      const boots = q.takeoff.lines.find((l: { key: string }) => l.key === "pipe_boots");
      expect(boots.extended.known).toBe(false);
      expect(q.materials.total.known).toBe(false);
      expect(q.directCost.value.known).toBe(false);
      expect(q.costDerived.total.known).toBe(false);
      expect(q.directRate.cash.total).toEqual({ known: true, value: "9250.00" });
      expect(q.warnings.some((x: { code: string; line: string }) => x.code === "price-unavailable" && x.line === "pipe_boots")).toBe(true);
      expect(JSON.stringify(q.warnings)).not.toContain("discontinued");
    });
  });

  describe("with a synthetic MAT-7 of 720 hours (stale-price fixture)", () => {
    let w: World;
    const settings: EngineSettings = { ...real, version: "synthetic-mat7", staleAfterHours: 720n };
    beforeAll(async () => {
      w = await createWorld({ engineSettings: settings });
    });
    afterAll(async () => w?.close());

    it("flags a price older than the threshold as stale with its age, then by hand, then current after re-entry", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("25.00", "6.00"));
      const p = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "shingles", packageUnit: "bundle", name: "Synthetic Duration bundle" });
      const old = new Date(Date.now() - 721 * 3_600_000).toISOString();
      const entered = await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/prices`, { price: "50.00", source: "synthetic shelf tag", observedAt: old });
      expect(entered.body.status).toMatchObject({ state: "stale", ageHours: "721" });
      expect(entered.body.status.reasons.join(" ")).toContain("MAT-7");
      let q = await quote(w, built);
      let shingles = q.takeoff.lines.find((l: { key: string }) => l.key === "shingles");
      expect(shingles.price).toMatchObject({ state: "stale", ageHours: "721", unitPrice: "50.00" });
      expect(q.warnings.some((x: { code: string; constant: string }) => x.code === "price-stale" && x.constant === "MAT-7")).toBe(true);
      // Stale stays known: the extended cost waits on QTY-3 here, not on the price.
      expect(shingles.extended.reason).toContain("QTY-3");

      const fresh = await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/prices`, { price: "52.00", source: "synthetic re-entry" });
      expect(fresh.body.status).toMatchObject({ state: "current", ageHours: "0", unitPrice: "52.00" });
      const marked = await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/flags`, { kind: "stale", reason: "synthetic: supplier notice" });
      expect(marked.body.status.state).toBe("stale");
      q = await quote(w, built);
      shingles = q.takeoff.lines.find((l: { key: string }) => l.key === "shingles");
      expect(shingles.price.state).toBe("stale");
      expect(shingles.price.reasons.join(" ")).toContain("marked stale");
      const again = await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/prices`, { price: "52.00", source: "synthetic re-entry after notice" });
      expect(again.body.status.state).toBe("current");
      q = await quote(w, built);
      expect(q.takeoff.lines.find((l: { key: string }) => l.key === "shingles").price.state).toBe("current");
      expect(q.constantsVersion).toBe("synthetic-mat7");
    });

    it("keeps a price 719 hours old, and one a minute inside 720, current through the API (review F31)", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("25.00", "6.00"));
      for (const [line, unit, ageMs, hours] of [
        ["underlayment", "roll", 719 * 3_600_000, "719"],
        ["fasteners", "box", 720 * 3_600_000 - 60_000, "719"],
      ] as const) {
        const p = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: line, packageUnit: unit, name: `Synthetic ${line}`, coverage: "1000", coverageSource: "synthetic label" });
        expect(p.status).toBe(201);
        const r = await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/prices`, { price: "60.00", source: "synthetic shelf tag", observedAt: new Date(Date.now() - ageMs).toISOString() });
        expect(r.body.status, line).toMatchObject({ state: "current", ageHours: hours, reasons: [] });
        const q = await quote(w, built);
        expect(q.takeoff.lines.find((l: { key: string }) => l.key === line).price, line).toMatchObject({ state: "current", ageHours: hours });
        expect(q.warnings.some((x: { code: string; line?: string }) => x.code === "price-stale" && x.line === line), line).toBe(false);
      }
    });
  });

  describe("with a synthetic QTY-6 of 1% of the sloped area (two-mode fixture, review F31)", () => {
    let w: World;
    const settings: EngineSettings = { ...real, version: "synthetic-qty6", twoModeTolerance: { percentOfSloped: percent("1") } };
    beforeAll(async () => {
      w = await createWorld({ engineSettings: settings });
    });
    afterAll(async () => w?.close());

    it("agrees inside the tolerance, at its edge, and disagrees beyond it, on the Measurements screen and the draft quote", async () => {
      type Case = { name: string; slopedSqFt: string; planSqFt: string; pitch: string; expectDifference: string; expectDifferencePercent: string; tolerances: Array<{ tolerance: { percentOfSloped?: string } | null; expectAgrees: boolean | null }> };
      const cases = fixture<{ cases: Case[] }>("two-mode.json").cases;
      const spec: RoofSpec = {
        structures: [{ id: "h", name: "House", kind: "house", edges: ZERO_EDGES, counts: ZERO_COUNTS }],
        sections: cases.map((c, i) => ({ id: `s${i}`, structureId: "h", name: `S${i}`, system: "asphalt_shingle", stories: 1, layers: 1, pitch: c.pitch, roofSqFt: c.slopedSqFt, plan: { sqFt: c.planSqFt, edge: "walls" } })),
      };
      const built = await buildRoof(w, w.ownerA, nextAddress(), spec);
      // The fixture's 1% entries (inside, and exactly at the edge); the third case is 2.96% apart, so 1% disagrees.
      const expected = cases.map((c) => c.tolerances.find((t) => t.tolerance?.percentOfSloped === "1")?.expectAgrees ?? false);
      expect(expected).toEqual([true, true, false]);
      const m = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/measurements`);
      const q = await quote(w, built);
      cases.forEach((c, i) => {
        const id = built.sections[`s${i}`]!;
        const onScreen = m.body.structures[0].sections.find((s: { id: string }) => s.id === id).twoMode;
        const onQuote = q.sections.find((s: { id: string }) => s.id === id).twoMode;
        for (const t of [onScreen, onQuote]) {
          expect(t.difference, c.name).toEqual({ known: true, value: c.expectDifference });
          expect(t.differencePercent, c.name).toEqual({ known: true, value: c.expectDifferencePercent });
          expect(t.agrees, c.name).toEqual({ known: true, value: expected[i] });
        }
        for (const warnings of [m.body.warnings, q.warnings]) {
          expect(warnings.some((x: { code: string; sectionId?: string }) => x.code === "two-mode-disagrees" && x.sectionId === id), c.name).toBe(!expected[i]);
          expect(warnings.some((x: { code: string; sectionId?: string }) => x.code === "two-mode-not-run" && x.sectionId === id), c.name).toBe(false);
        }
      });
    });
  });
});
