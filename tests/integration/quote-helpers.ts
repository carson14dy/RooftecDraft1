import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { type EngineSettings, type PaymentSettings, type RecipeLineKey, dollars, paymentSettingsFromConstants, percent, settingsFromConstants } from "@rooftec/domain/server";
import { expect } from "vitest";

import type { Member, RoofSpec, World } from "./helpers";

export { flat, pdfText } from "../pdf-text";

// T12 test helpers: synthetic settings, the pricebook, and the prepare, approve and accept calls. Every price,
// rate and setting here is synthetic test data (D9), deliberately odd so a leak is easy to find.

export const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../fixtures/golden/${name}`, import.meta.url), "utf8")) as T;

export const real = settingsFromConstants();

type DepositRule = NonNullable<PaymentSettings["depositRule"]>;

export const realPayments = paymentSettingsFromConstants();

/** Synthetic MNY-7 readings, test data only (D9): cap off, and cap on at 10% capped at $1,000 (the lesser of the two). */
export const SYNTHETIC_CAP_OFF: DepositRule = { cap: "off" };
export const SYNTHETIC_CAP_ON: DepositRule = { cap: "on", percent: percent("10"), maxCents: dollars("1000") };

/** Synthetic payment settings ("synthetic-" version, refused in production by the stage 3 seam): cap off and a synthetic CLK-9 of 120 days unless `over` says otherwise. */
export function syntheticPayments(version: string, over: Partial<PaymentSettings> = {}): PaymentSettings {
  return { ...realPayments, version: `synthetic-${version}`, depositRule: SYNTHETIC_CAP_OFF, lienDays: 120n, ...over };
}

/** The recorded constants plus synthetic values for the lines Carson has not set. */
export function synthetic(version: string, over: Partial<EngineSettings> = {}): EngineSettings {
  return { ...real, version: `synthetic-${version}`, ...over };
}

/** A full synthetic setting set: waste, overhead, margin, floor, MAT-7, CLK-10 and the PRC-8 maximum. */
export function syntheticFull(version: string, over: Partial<EngineSettings> = {}): EngineSettings {
  return synthetic(version, {
    waste: percent("10"),
    overhead: percent("10"),
    margin: percent("20"),
    marginFloor: percent("15"),
    staleAfterHours: 72n,
    priceHoldDays: 30n,
    overheadOverrideMax: percent("15"),
    ...over,
  });
}

/**
 * A fresh idempotency key: 16 random hex characters with a letter after every third, so it never holds four digits in a row. Plain hex
 * held 12 or more digits in a row about once in a hundred keys, and the card-number guard (payment-events.ts) then answered 400.
 */
export const key = (prefix = "t12") => `${prefix}-${randomBytes(8).toString("hex").replace(/(.{3})/g, "$1x")}`;

export const ZERO_EDGES = { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" };
export const ZERO_COUNTS = { roof_vent: "0", pipe_boot: "0" };

/** One asphalt, one-layer section of `sqFt` at the pitch, with every edge and count measured as 0. */
export function oneSection(sqFt: string, pitch: RoofSpec["sections"][number]["pitch"], name = "A main"): RoofSpec {
  return {
    structures: [{ id: "h", name: "House", kind: "house", edges: ZERO_EDGES, counts: ZERO_COUNTS }],
    sections: [{ id: "A", structureId: "h", name, system: "asphalt_shingle", stories: 1, layers: 1, pitch, roofSqFt: sqFt }],
  };
}

export interface SyntheticPrice {
  price: string;
  coverage: string | null;
  unit: string;
}

/** Odd synthetic prices on every recipe line, so the materials are known and any leak is findable. */
export const ODD_PRICES: Record<RecipeLineKey, SyntheticPrice> = {
  shingles: { price: "71.37", coverage: null, unit: "bundle" },
  starter: { price: "43.91", coverage: "100", unit: "bundle" },
  hip_ridge: { price: "57.13", coverage: "30", unit: "bundle" },
  underlayment: { price: "99.47", coverage: "1000", unit: "roll" },
  ice_water: { price: "91.53", coverage: "66", unit: "roll" },
  drip_edge: { price: "8.69", coverage: "10", unit: "piece" },
  vents: { price: "21.47", coverage: "1", unit: "each" },
  pipe_boots: { price: "15.83", coverage: "1", unit: "each" },
  fasteners: { price: "907.31", coverage: "2750", unit: "box" },
};

/** Adds one product with one observed price per line, through the API, by an Owner/Admin. Returns product ids. */
export async function addPrices(w: World, owner: Member, prices: Partial<Record<RecipeLineKey, SyntheticPrice>>): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const [line, p] of Object.entries(prices) as [RecipeLineKey, SyntheticPrice][]) {
    const made = await w.request(owner, "POST", "/api/pricebook/products", {
      recipeLine: line,
      packageUnit: p.unit,
      name: `Synthetic ${line}`,
      ...(p.coverage === null ? {} : { coverage: p.coverage, coverageSource: "synthetic test value" }),
    });
    expect(made.status, `${line}: ${JSON.stringify(made.body)}`).toBe(201);
    const priced = await w.request(owner, "POST", `/api/pricebook/products/${made.body.id}/prices`, { price: p.price, source: "synthetic shelf tag" });
    expect(priced.status, `${line} price`).toBe(201);
    ids[line] = made.body.id;
  }
  return ids;
}

export type Pricing = { mode: "direct-rate"; basis: "cash" | "insurance" } | { mode: "cost-derived" } | { mode: "final-entered"; total: string };

export const CASH: Pricing = { mode: "direct-rate", basis: "cash" };

/** The Quote page's data. */
export async function quotePage(w: World, m: Member, projectId: string) {
  const r = await w.request(m, "GET", `/api/projects/${projectId}/quote`);
  expect(r.status).toBe(200);
  return r.body;
}

/** The latest version id on an option (or option 1), or null. */
export async function headOf(w: World, m: Member, projectId: string, optionId?: string): Promise<string | null> {
  const page = await quotePage(w, m, projectId);
  const opt = optionId ?? page.options.find((o: { position: number }) => o.position === 1)?.id;
  const versions = page.versions.filter((v: { optionId: string }) => v.optionId === opt);
  return versions.length === 0 ? null : versions.at(-1).id;
}

/** POST /quote-versions with the head read first (unless given) and a fresh key (unless given). */
export async function prepare(
  w: World,
  m: Member,
  projectId: string,
  body: { pricing: Pricing; optionId?: string; expectedHeadVersionId?: string | null; idempotencyKey?: string } & Record<string, unknown>,
) {
  const expectedHeadVersionId = "expectedHeadVersionId" in body ? body.expectedHeadVersionId : await headOf(w, m, projectId, body.optionId);
  return w.request(m, "POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: key("prepare"), ...body, expectedHeadVersionId });
}

/** Prepares and expects 201; returns the detail body. */
export async function prepared(w: World, m: Member, projectId: string, body: Parameters<typeof prepare>[3]) {
  const r = await prepare(w, m, projectId, body);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
}

/** POST /approve with the revision and snapshot hash read from GET. */
export async function approve(w: World, m: Member, versionId: string, over: Record<string, unknown> = {}) {
  const v = await w.request(w.ownerA, "GET", `/api/quote-versions/${versionId}`);
  return w.request(m, "POST", `/api/quote-versions/${versionId}/approve`, { revision: v.body.version.revision, snapshotSha256: v.body.hashes.snapshotSha256, ...over });
}

/** The fingerprints of every pending warning in a 409 acknowledge_required answer: the person pressed Acknowledge on each (docs/spec/acknowledge.md). */
export function fingerprintsOf(r: { body: { warnings?: Array<{ fingerprint: string; acknowledged: unknown }> } }): string[] {
  return (r.body.warnings ?? []).filter((x) => !x.acknowledged).map((x) => x.fingerprint);
}

/** Approve; if the app asks for an acknowledgement, press it for every warning and send the same request again. */
export async function approveAcknowledging(w: World, m: Member, versionId: string, over: Record<string, unknown> = {}) {
  const first = await approve(w, m, versionId, over);
  if (first.status !== 409 || first.body.error !== "acknowledge_required") return first;
  return approve(w, m, versionId, { ...over, acknowledge: fingerprintsOf(first) });
}

export async function approved(w: World, m: Member, versionId: string) {
  const r = await approve(w, m, versionId);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

/** POST /accept with the revision and document hash read from GET (any field overridable). */
export async function accept(w: World, m: Member, versionId: string, over: Record<string, unknown> = {}) {
  const v = await w.request(w.ownerA, "GET", `/api/quote-versions/${versionId}`);
  return w.request(m, "POST", `/api/quote-versions/${versionId}/accept`, {
    revision: v.body.version.revision,
    documentSha256: v.body.version.documentSha256,
    idempotencyKey: key("accept"),
    method: "signed_paper",
    note: "Synthetic: the customer signed the printed quote at the kitchen table.",
    ...over,
  });
}

/** A new option on the project, through the API. */
export async function newOption(w: World, m: Member, projectId: string, name = "Option") {
  const r = await w.request(m, "POST", `/api/projects/${projectId}/estimate-options`, { name, idempotencyKey: key("option") });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.option.id as string;
}
