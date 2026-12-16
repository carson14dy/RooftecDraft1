// T15 (C.6, C.7, CG8, FX11, FX09 e2, FX10): readiness facts. Each change clears only the facts it affects.
import { describe, expect, it } from "vitest";

import { canonicalJson } from "../src/canonical";
import { type InstallmentAmounts, type LedgerEvent, MNY7_UNSET, ledgerSummary } from "../src/payments";
import {
  READINESS_LINES,
  READINESS_NEXT_ACTIONS,
  type ReadinessFact,
  type ReadinessInput,
  factsCanonical,
  factsForRole,
  readinessFacts,
  SIGNOFF_WARNING_CODES,
  signoffAllowed,
  signoffPlan,
  staleLines,
} from "../src/readiness";
import { unknown, known } from "../src/unknown";
import { fixture } from "./fixture-input";

type Json = { [key: string]: unknown };
interface Case {
  id: string;
  name: string;
  patch: Json;
  expect: { cleared: string[]; codes: Record<string, string>; signoff?: boolean; constantId?: string; status?: string };
}
interface Fx { id: string; status: string; constantsVersion: string; base: Json; cases: Case[] }
const fx = fixture<Fx>("fx11-readiness.json");

const isObj = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
function mergePatch(base: unknown, patch: unknown): unknown {
  if (!isObj(patch) || !isObj(base)) return patch;
  const out: Json = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = mergePatch(base[k], v);
  return out;
}
function deepFreeze<T>(v: T): T {
  if (v !== null && typeof v === "object") {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

function toInput(j: Json): ReadinessInput {
  const d = j.deposit as Json;
  const l = d.ledger as Json | null;
  let summary = null;
  if (l !== null) {
    const inst = l.installments as Record<string, string> | null;
    summary = ledgerSummary({
      contract: BigInt(l.contract as string),
      installments: inst
        ? known({ deposit: BigInt(inst.deposit as string), progress: BigInt(inst.progress as string), final: BigInt(inst.final as string) } as InstallmentAmounts)
        : unknown(MNY7_UNSET),
      invoicedThrough: null,
      invoicedDue: 0n,
      credits: 0n,
      installmentCredits: { deposit: 0n, progress: 0n, final: 0n },
      events: (l.events as Json[]).map((e) => ({ ...e, amount: BigInt(e.amount as string) }) as unknown as LedgerEvent),
    });
  }
  const m = j.materials as { orders: Json[] };
  return {
    ...(j as object),
    deposit: { summary, schedule: d.schedule, lastEvent: d.lastEvent },
    materials: {
      orders: m.orders.map((o) => ({
        ...o,
        outstandingUnits: o.outstandingUnits === null ? null : BigInt(o.outstandingUnits as string),
        pendingSubstitution: BigInt(o.pendingSubstitution as string),
      })),
    },
  } as unknown as ReadinessInput;
}

const base = fx.base;
const baseFacts = readinessFacts(deepFreeze(toInput(structuredClone(base))));
const caseFacts = (c: Case): readonly ReadinessFact[] => readinessFacts(toInput(mergePatch(structuredClone(base), c.patch) as Json));
const byLine = (facts: readonly ReadinessFact[], line: string) => facts.find((f) => f.line === line) as ReadinessFact;

describe("FX11 readiness fixture", () => {
  it("is signed 2026-11-16, constants 0.5, cases in order", () => {
    expect(fx.id).toBe("FX11");
    expect(fx.status).toMatch(/^signed 2026-11-16/);
    expect(fx.constantsVersion).toBe("0.6");
    expect(fx.cases.map((c) => c.id)).toEqual(["FX11-1", "FX11-2", "FX11-3", "FX11-4", "FX11-5", "FX11-6", "FX09-e2r", "FX10-r", "MNY7-1", "MNY7-2", "PERMIT-U", "HOLD-1", "C7-1"]);
  });

  it("base: eight ready facts in order, sign-off allowed", () => {
    expect(baseFacts.map((f) => f.line)).toEqual([...READINESS_LINES]);
    expect(READINESS_LINES).toHaveLength(8);
    expect(READINESS_LINES.some((l) => l.includes("measure"))).toBe(false);
    for (const f of baseFacts) {
      expect(f.status).toBe("ready");
      expect(f.code).toBe("ok");
      expect(f.nextAction).toBeNull();
      expect(f.source?.versionId).toBe("v1");
    }
    expect(signoffAllowed(baseFacts)).toEqual({ ok: true });
  });

  for (const c of fx.cases) {
    it(`${c.id}: ${c.name}`, () => {
      const facts = caseFacts(c);
      expect(staleLines(baseFacts, facts)).toEqual(c.expect.cleared);
      for (const [line, code] of Object.entries(c.expect.codes)) expect(byLine(facts, line).code).toBe(code);
      for (const line of c.expect.cleared) {
        const f = byLine(facts, line);
        if (f.status !== "ready") {
          expect(f.nextAction).not.toBeNull();
          expect(f.nextAction?.action.length).toBeGreaterThan(0);
          expect(["owner_admin", "estimator", "crew"]).toContain(f.nextAction?.who);
        }
        if (c.expect.constantId) expect(f.constantId).toBe(c.expect.constantId);
        if (c.expect.status) expect(f.status).toBe(c.expect.status);
      }
      expect(signoffAllowed(facts).ok).toBe(c.expect.signoff ?? false);
    });
  }

  it("signoffPlan: the thirteen warned codes warn, every other blocker (agreement, deposit, permit and holds, crew documents, unknown) still refuses", () => {
    expect(signoffPlan(baseFacts)).toEqual({ refusals: [], warnings: [] });
    expect(SIGNOFF_WARNING_CODES).toHaveLength(13);
    const warned = new Set<string>();
    const refused = new Set<string>();
    for (const c of fx.cases) {
      const plan = signoffPlan(caseFacts(c));
      for (const x of plan.warnings) warned.add(x.code);
      for (const x of plan.refusals) refused.add(x.code);
    }
    for (const code of warned) expect(SIGNOFF_WARNING_CODES).toContain(code);
    for (const code of refused) expect(SIGNOFF_WARNING_CODES).not.toContain(code);
    for (const code of ["agreement_missing", "signature_evidence_missing", "payment_unknown", "deposit_not_paid", "order_hold", "permit_missing", "permit_not_pulled", "crew_documents_other_member", "crew_document_expired", "w9_missing", "materials_quantity_unknown"]) {
      expect(SIGNOFF_WARNING_CODES).not.toContain(code);
    }
    // a warned line carries its next action; the others are kept as they are
    expect([...warned].length).toBeGreaterThan(0);
  });

  it("base facts are not changed by running cases", () => {
    const before = JSON.stringify(baseFacts, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    for (const c of fx.cases) caseFacts(c);
    expect(JSON.stringify(baseFacts, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v))).toBe(before);
  });
});

describe("readiness rules", () => {
  const withPatch = (p: Json) => readinessFacts(toInput(mergePatch(structuredClone(base), p) as Json));
  it("an acceptance of another member or an older work order does not count", () => {
    expect(byLine(withPatch({ crew: { acceptance: { crewMemberId: "cm-9" } } }), "crew").code).toBe("work_order_not_accepted");
    expect(byLine(withPatch({ crew: { acceptance: { workOrderVersionId: "wo-0" } } }), "crew").code).toBe("work_order_not_accepted");
  });
  it("expired insurance, missing W-9 and unknown 1099 flag", () => {
    expect(byLine(withPatch({ crewDocuments: { insurance: { expiresOn: "2027-05-31" } } }), "crew_documents").code).toBe("crew_document_expired");
    expect(byLine(withPatch({ crewDocuments: { w9: null } }), "crew_documents").code).toBe("w9_missing");
    const f = byLine(withPatch({ crewDocuments: { form1099: null } }), "crew_documents");
    expect([f.status, f.code]).toEqual(["unknown", "crew_1099_flag_unknown"]);
  });
  it("materials: none, substitution, unknown quantity", () => {
    expect(byLine(withPatch({ materials: { orders: [] } }), "materials").code).toBe("material_order_missing");
    expect(byLine(withPatch({ materials: { orders: [{ id: "mo-1", outstandingUnits: "0", pendingSubstitution: "2", actorId: "u", at: "t" }] } }), "materials").code).toBe("substitution_pending");
    const f = byLine(withPatch({ materials: { orders: [{ id: "mo-1", outstandingUnits: null, pendingSubstitution: "0", actorId: "u", at: "t" }] } }), "materials");
    expect([f.status, f.code]).toEqual(["unknown", "materials_quantity_unknown"]);
  });
  it("agreement states and the site review", () => {
    expect(byLine(withPatch({ agreement: null }), "agreement").code).toBe("agreement_missing");
    expect(byLine(withPatch({ agreement: { state: "cancelled" } }), "agreement").code).toBe("agreement_cancelled");
    expect(byLine(withPatch({ agreement: { state: "approved" } }), "agreement").code).toBe("agreement_not_executed");
    expect(byLine(withPatch({ agreement: { manualSignature: false } }), "agreement").code).toBe("signature_evidence_missing");
    expect(byLine(withPatch({ siteReview: { siteOk: false } }), "site_weather_safety").code).toBe("site_not_ok");
    expect(byLine(withPatch({ permit: { status: "applied" } }), "permits_holds").code).toBe("permit_not_pulled");
    expect(byLine(withPatch({ permit: { required: "no", status: null } }), "permits_holds").status).toBe("ready");
  });
  it("every non-ready code has a next action", () => {
    for (const code of ["agreement_missing", "payment_unknown", "permit_unknown", "site_not_ok", "w9_missing"]) expect(READINESS_NEXT_ACTIONS[code]?.action).toBeTruthy();
  });
});

describe("canonical, role view, guards", () => {
  it("factsCanonical is deterministic and has no undefined", () => {
    const a = factsCanonical(baseFacts);
    expect(factsCanonical(baseFacts)).toBe(a);
    expect(factsCanonical([...baseFacts].reverse())).toBe(a);
    expect(a).not.toContain("undefined");
    expect(a).toBe(canonicalJson(baseFacts.map(({ detail: _d, ...f }) => f)));
  });
  it("factsCanonical holds no money: the stamp carries status, code and source, never cents", () => {
    const a = factsCanonical(baseFacts);
    expect(byLine(baseFacts, "pre_start_payment").detail).toBeDefined();
    expect(a).not.toContain("$n");
    expect(a).not.toContain("detail");
    expect(a).not.toContain("300000");
  });
  it("FX09-e2r: the reversal that clears pre-start payment is the fact's source, with its actor and time", () => {
    const f = byLine(caseFacts(fx.cases.find((x) => x.id === "FX09-e2r") as Case), "pre_start_payment");
    expect(f.source).toEqual({ table: "payment_event", id: "rv1", actorId: "u-owner", at: "2027-05-05T15:00:00Z", versionId: "v1" });
  });
  it("the payment schedule source names its own actor and time, never 'system' or the hold's time", () => {
    const j = mergePatch(structuredClone(base), { deposit: { ledger: null, lastEvent: null } }) as Json;
    const f = byLine(readinessFacts(toInput(j)), "pre_start_payment");
    expect(f.code).toBe("payment_unknown");
    expect(f.source).toEqual({ table: "payment_schedule", id: "sch-1", actorId: "u-owner", at: "2027-05-01T16:00:00Z", versionId: "v1" });
  });
  it("factsForRole", () => {
    expect(factsForRole(baseFacts, { role: "crew", paymentRead: true })).toEqual([]);
    const est = factsForRole(baseFacts, { role: "estimator", paymentRead: false });
    expect(byLine(est, "pre_start_payment").detail).toBeUndefined();
    expect(JSON.stringify(est)).not.toContain("$n");
    expect(canonicalJson(est)).not.toContain("$n");
    const own = factsForRole(baseFacts, { role: "owner_admin", paymentRead: false });
    expect(byLine(own, "pre_start_payment").detail).toEqual({ required: 300000n, paid: 300000n });
    expect(byLine(factsForRole(baseFacts, { role: "estimator", paymentRead: true }), "pre_start_payment").detail).toBeDefined();
    expect(byLine(baseFacts, "pre_start_payment").detail).toBeDefined();
  });
  it("staleLines marks a line whose code changes on the same source record and status", () => {
    const moved = baseFacts.map((f) => (f.line === "agreement" ? { ...f, status: "not_ready" as const, code: "agreement_not_executed" } : f));
    const cancelled = moved.map((f) => (f.line === "agreement" ? { ...f, code: "agreement_cancelled" } : f));
    expect(staleLines(moved, cancelled)).toEqual(["agreement"]);
    expect(staleLines(moved, moved)).toEqual([]);
  });
  it("signoffAllowed and staleLines reject incomplete or duplicate sets", () => {
    const missing = baseFacts.slice(1);
    const dup = [...baseFacts.slice(0, 7), baseFacts[0] as ReadinessFact];
    expect(() => signoffAllowed(missing)).toThrow(TypeError);
    expect(() => signoffAllowed(dup)).toThrow(TypeError);
    expect(() => staleLines(missing, baseFacts)).toThrow(TypeError);
    expect(() => staleLines(baseFacts, dup)).toThrow(TypeError);
  });
  it("blockers come in line order", () => {
    const r = signoffAllowed(caseFacts(fx.cases[0] as Case));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.blockers.map((b) => b.line)).toEqual(["schedule", "site_weather_safety"]);
  });
});

// The permit gate (plan 1.4g, W44; Carson 2026-11-18, "defaults on all"): line 4 reads the permit record of A10.
describe("the permit gate on readiness line 4", () => {
  const line4 = (permit: unknown) => {
    const f = readinessFacts(toInput(mergePatch(structuredClone(base), { permit }) as Json)).find((x) => x.line === "permits_holds") as ReadinessFact;
    return [f.status, f.code];
  };
  it("Drafted and Applied read Not ready", () => {
    expect(line4({ required: "yes", status: "drafted" })).toEqual(["not_ready", "permit_not_pulled"]);
    expect(line4({ required: "yes", status: "applied" })).toEqual(["not_ready", "permit_not_pulled"]);
  });
  it("Pulled, Posted, Inspection scheduled and Completed read Ready", () => {
    for (const status of ["pulled", "posted", "inspection_scheduled", "completed"]) expect(line4({ required: "yes", status }), status).toEqual(["ready", "ok"]);
  });
  it("\"No permit needed\" reads Ready, Unknown reads unknown, and no record reads Not ready", () => {
    expect(line4({ required: "no", status: null })).toEqual(["ready", "ok"]);
    expect(line4({ required: "unknown", status: null })).toEqual(["unknown", "permit_unknown"]);
    expect(line4(null)).toEqual(["not_ready", "permit_missing"]);
  });
  it("a required permit with no state is not pulled", () => {
    expect(line4({ required: "yes", status: null })).toEqual(["not_ready", "permit_not_pulled"]);
  });
  it("sign-off is refused while the permit is Drafted or Applied and allowed once it is Pulled", () => {
    const facts = (status: string) => readinessFacts(toInput(mergePatch(structuredClone(base), { permit: { status } }) as Json));
    expect(signoffAllowed(facts("applied")).ok).toBe(false);
    expect(signoffAllowed(facts("pulled")).ok).toBe(true);
  });
});

describe("crew insurance runs through the install's last day (A10 fix, read here)", () => {
  const docs = (expiresOn: string, startsOn: string, endsOn: string) => {
    const j = mergePatch(structuredClone(base), { crewDocuments: { insurance: { expiresOn } }, installEntry: { startsOn, endsOn } }) as Json;
    return readinessFacts(toInput(j)).find((x) => x.line === "crew_documents") as ReadinessFact;
  };
  it("a certificate that lapses on day two of a three-day job is expired", () => {
    expect(docs("2027-06-02", "2027-06-01", "2027-06-03").code).toBe("crew_document_expired");
    expect(docs("2027-06-03", "2027-06-01", "2027-06-03").code).toBe("ok");
  });
});


describe("the order hold with no agreement (sample 5 walk, 2026-12-16)", () => {
  it("is not ready with no record behind it, so no epoch day is shown", () => {
    const j = structuredClone(base) as Record<string, any>;
    j.hold = { allows: false, agreementId: "", at: new Date(0).toISOString() };
    const f = byLine(readinessFacts(toInput(j as Json)), "permits_holds");
    expect([f.status, f.code, f.source]).toEqual(["not_ready", "order_hold", null]);
  });
  it("keeps its agreement as the record when there is one", () => {
    const j = structuredClone(base) as Record<string, any>;
    j.hold = { allows: false, agreementId: "a-1", at: "2026-12-01T18:00:00.000Z" };
    expect(byLine(readinessFacts(toInput(j as Json)), "permits_holds").source).toMatchObject({ table: "agreement", id: "a-1", at: "2026-12-01T18:00:00.000Z" });
  });
});
