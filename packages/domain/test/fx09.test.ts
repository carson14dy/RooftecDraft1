// T14 stage 1: runs every case of FX09 (installments and the payment ledger) and the T14 named cases through the
// domain functions, plus randomized properties: no value goes negative, and unset gives unknown, never 0.
// FX09_FILE is a test-only hook: the red run points it at a mutated COPY of fx09-installments.json to prove the
// assertions can fail. It is unset in CI, so the committed fixture is what runs.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { entered } from "../src/labels";
import type { S49Block } from "../src/agreement-document";
import { mulDivHalfUp } from "../src/fixed";
import { LIEN_DAYS_UNSET, lastWorkDay, lienDeadline } from "../src/lien";
import {
  type DepositRule,
  type InstallmentAmounts,
  type InstallmentKind,
  type LedgerEvent,
  type LedgerSummary,
  checkSchedule,
  depositCap,
  installmentPaid,
  invoiceDue,
  ledgerSummary,
  splitByCumulative,
} from "../src/payments";
import { applicability, inboundOutcome } from "../src/payment-events";
import { buildInvoice, invoiceLines } from "../src/payment-document";
import { HUNDRED_PERCENT } from "../src/units";
import { known, unknown } from "../src/unknown";
import { fixture } from "./fixture-input";

const AT = "2026-11-06T15:00:00Z";

interface RawEvent {
  id: string;
  kind: LedgerEvent["kind"];
  amount: string;
  installment: InstallmentKind | null;
  relatesTo: string | null;
  mode: LedgerEvent["mode"];
  payer: LedgerEvent["payer"];
}
interface RawLedger {
  contract: string;
  installments: Record<InstallmentKind, string> | null;
  invoicedThrough: InstallmentKind | null;
  invoicedDue: string;
  credits: string;
  events?: RawEvent[];
}
interface RawStep {
  event: RawEvent;
  expect: Record<string, string | boolean>;
}
interface RawCase {
  id: string;
  name: string;
  layer: string;
  integration: string;
  expect: Record<string, any>;
  schedule?: {
    contract: string;
    amounts: Record<InstallmentKind, string>;
    rule: null | { cap: "off" } | { cap: "on"; percent: string; maxCents: string };
  };
  ledger?: RawLedger;
  steps?: RawLedger & { steps: RawStep[] };
  refusals?: { prior: string[]; event: RawEvent; waitingFor: string }[];
  replay?: { existingSha: string; incomingSha: string };
}
interface Fx09 {
  status: string;
  cases: RawCase[];
}

const file = process.env.FX09_FILE;
const fx09: Fx09 = file ? (JSON.parse(readFileSync(file, "utf8")) as Fx09) : fixture<Fx09>("fx09-installments.json");

const event = (r: RawEvent): LedgerEvent => ({
  id: r.id,
  kind: r.kind,
  amount: BigInt(r.amount),
  installment: r.installment,
  relatesTo: r.relatesTo,
  mode: r.mode,
  payer: r.payer,
});

const amountsOf = (r: Record<InstallmentKind, string>): InstallmentAmounts => ({
  deposit: BigInt(r.deposit),
  progress: BigInt(r.progress),
  final: BigInt(r.final),
});

function summarize(l: RawLedger, events: readonly LedgerEvent[]): LedgerSummary {
  return ledgerSummary({
    contract: BigInt(l.contract),
    installments: l.installments === null ? unknown("installment amounts not set (MNY-7)") : known(amountsOf(l.installments)),
    invoicedThrough: l.invoicedThrough,
    invoicedDue: BigInt(l.invoicedDue),
    credits: BigInt(l.credits),
    events,
  });
}

const INTEGRATION_ONLY = new Set(["outcome", "inboundEvents", "paymentEvents", "receipts", "collected_replay"]);
const PAID_KEYS: Readonly<Record<string, InstallmentKind>> = { depositPaid: "deposit", progressPaid: "progress", finalPaid: "final" };

function compare(summary: LedgerSummary, exp: Record<string, unknown>, skip: readonly string[] = []): void {
  for (const [key, value] of Object.entries(exp)) {
    if (INTEGRATION_ONLY.has(key) || skip.includes(key)) {
      if (["inboundEvents", "paymentEvents", "receipts"].includes(key)) expect(Number.isInteger(value)).toBe(true);
      continue;
    }
    if (key in PAID_KEYS) {
      expect(installmentPaid(summary, PAID_KEYS[key] as InstallmentKind), key).toEqual(known(value));
    } else if (key === "remainingNotInvoiced") {
      expect(summary.remainingNotInvoiced, key).toEqual(known(BigInt(value as string)));
    } else {
      expect((summary as unknown as Record<string, unknown>)[key], key).toBe(BigInt(value as string));
    }
  }
}

const ID_LIST = ["FX09-a1", "FX09-a2", "FX09-a3", "FX09-a4", "FX09-b1", "FX09-c1", "FX09-c2", "FX09-d1", "FX09-d2", "FX09-d3", "FX09-e1", "FX09-e2", "FX09-f1", "FX09-f2", "FX09-g1", "FX10-m1", "FX10-m2"];

describe("FX09 installments and the payment ledger", () => {
  it("lists the signed cases in order", () => {
    expect(fx09.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
    expect(fx09.cases.map((c) => c.id)).toEqual(ID_LIST);
    for (const c of fx09.cases) expect(c.integration.length, c.id).toBeGreaterThan(0);
  });

  for (const c of fx09.cases) {
    describe(c.id, () => {
      if (c.layer === "not_run") {
        it("is not run and says why", () => {
          expect(typeof c.expect.notRun).toBe("string");
        });
        return;
      }
      if (c.schedule) {
        const s = c.schedule;
        it("schedule", () => {
          const contract = BigInt(s.contract);
          const rule: DepositRule | null =
            s.rule === null ? null : s.rule.cap === "off" ? { cap: "off" } : { cap: "on", percent: BigInt(s.rule.percent), maxCents: BigInt(s.rule.maxCents) };
          const { depositCap: capExpect, ...rest } = c.expect;
          expect(checkSchedule({ contract, amounts: amountsOf(s.amounts), rule })).toEqual(rest);
          if (capExpect !== undefined) expect(depositCap(contract, rule)).toEqual(known(BigInt(capExpect)));
        });
      }
      if (c.ledger) {
        const l = c.ledger;
        it("ledger", () => {
          const summary = summarize(l, (l.events ?? []).map(event));
          compare(summary, c.expect);
        });
      }
      if (c.steps) {
        const st = c.steps;
        it("steps", () => {
          const sofar: LedgerEvent[] = [];
          let summary: LedgerSummary | null = null;
          for (const step of st.steps) {
            const e = event(step.event);
            expect(applicability(e, sofar), step.event.id).toEqual({ ok: true });
            sofar.push(e);
            summary = summarize(st, sofar);
            compare(summary, step.expect);
          }
          compare(summary as LedgerSummary, c.expect);
        });
        if (c.refusals) {
          const byId = new Map(st.steps.map((s) => [s.event.id, event(s.event)]));
          it("refusals", () => {
            for (const r of c.refusals ?? []) {
              const prior = r.prior.map((id) => byId.get(id) as LedgerEvent);
              expect(prior.every((p) => p !== undefined)).toBe(true);
              expect(applicability(event(r.event), prior), r.event.id).toEqual({ ok: false, waitingFor: r.waitingFor });
            }
          });
        }
      }
      if (c.replay) {
        const r = c.replay;
        it("replay", () => {
          expect(inboundOutcome({ sha: r.existingSha }, r.incomingSha)).toBe(c.expect.outcome);
          if (c.ledger && c.expect.collected !== undefined) {
            const before = summarize(c.ledger, (c.ledger.events ?? []).map(event));
            expect(before.collected).toBe(BigInt(c.expect.collected));
          }
        });
      }
    });
  }
});

interface Named {
  cases: (RawCase & { lien?: any; progress?: any })[];
}
const named = fixture<Named>("t14-named-cases.json");

describe("T14 named cases", () => {
  const byId = (id: string) => named.cases.find((c) => c.id === id) as Named["cases"][number];

  it("lists the cases and marks the CPA export not run", () => {
    expect(named.cases.map((c) => c.id)).toEqual(["T14-LIEN-1", "T14-PROG-1", "T14-CPA-1"]);
    const cpa = byId("T14-CPA-1");
    expect(cpa.layer).toBe("not_run");
    expect(typeof cpa.expect.notRun).toBe("string");
  });

  it("T14-LIEN-1: the lien deadline", () => {
    const c = byId("T14-LIEN-1");
    const { workDays, days, coversThrough } = c.lien;
    const last = lastWorkDay(workDays);
    expect(last).toEqual(known(c.expect.lastWorkDay));
    expect(lienDeadline({ last, days: BigInt(days), coversThrough })).toEqual(known(c.expect.deadline));
    // The fixture's unsetReason text is the old wording; its line changes only with a dated sign-off (A10 round 1).
    expect(lienDeadline({ last, days: null, coversThrough })).toEqual(unknown(LIEN_DAYS_UNSET));
    expect(lienDeadline({ last, days: BigInt(days), coversThrough: c.expect.unknownWhenCoversThrough }).known).toBe(false);
  });

  it("T14-PROG-1: the progress split, the amount due and the invoice text", () => {
    const c = byId("T14-PROG-1");
    const p = c.progress;
    const contract = BigInt(p.contract);
    const split = splitByCumulative(contract, p.cumulative.map((x: string) => BigInt(x)) as [bigint, bigint, bigint]);
    expect(split).toEqual(c.expect.split.map((x: string) => BigInt(x)));
    const collected = BigInt(p.collected);
    const dueNow = invoiceDue({ through: p.through, installments: { deposit: split[0], progress: split[1], final: split[2] }, collected });
    expect(dueNow).toEqual(known(BigInt(c.expect.dueNow)));
    const s49: S49Block = {
      legalName: entered("Synthetic Roofing LLC", "company record", AT),
      address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
      cityLicense: null,
      exciseLicense: null,
    };
    const doc = buildInvoice({
      s49,
      customer: entered("Synthetic Customer", "test", AT),
      property: entered("100 Example Ave, Sioux Falls, SD", "test", AT),
      issuedDay: "2027-06-01",
      installment: "progress",
      dueUpon: entered("material delivery", "test", AT),
      contract,
      paidToDate: collected,
      dueNow: BigInt(c.expect.dueNow),
      lienWaiver: "progress",
    });
    const printed = invoiceLines(doc).map((l) => l.text).join("\n");
    for (const s of c.expect.printed) expect(printed).toContain(s);
    const rc = c.expect.roundingCheck;
    expect(mulDivHalfUp(BigInt(rc.contract), BigInt(rc.percent), HUNDRED_PERCENT)).toBe(BigInt(rc.cents));
    expect(mulDivHalfUp(999999n, 100000n, HUNDRED_PERCENT)).toBe(100000n);
  });
});

// Deterministic bigint LCG (no Math.random).
function lcg(seed: bigint): (n: number) => number {
  let s = seed;
  return (n) => {
    s = (s * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
    return Number((s >> 33n) % BigInt(n));
  };
}

const KINDS: LedgerEvent["kind"][] = ["pending", "settled", "failed", "held_by_mortgagee", "released_by_mortgagee", "refund", "reversal"];
const INSTALLMENTS: InstallmentKind[] = ["deposit", "progress", "final"];
const AMOUNTS = [50_000n, 100_000n, 250_000n, 300_000n];
const BASE: Omit<RawLedger, "events"> = {
  contract: "1000000",
  installments: { deposit: "300000", progress: "300000", final: "400000" },
  invoicedThrough: null,
  invoicedDue: "0",
  credits: "0",
};

function candidate(rand: (n: number) => number, accepted: LedgerEvent[], n: number): LedgerEvent {
  const kind = KINDS[rand(KINDS.length)] as LedgerEvent["kind"];
  const id = `e${n}`;
  const pick = (): LedgerEvent | null => (accepted.length === 0 ? null : (accepted[rand(accepted.length)] as LedgerEvent));
  const needsRelated = kind !== "pending" && kind !== "held_by_mortgagee";
  const useRelated = needsRelated && (kind !== "settled" || rand(2) === 0);
  const rel = useRelated ? pick() : null;
  const relatesTo = rel?.id ?? null;
  const withInstallment = !needsRelated || (kind === "settled" && !useRelated);
  // A related row with no earlier id still gets a dangling id, which applicability() waits on and the filter drops.
  const dangling = useRelated && rel === null ? "missing" : relatesTo;
  const mode: LedgerEvent["mode"] = rel && rand(10) > 0 ? rel.mode : rand(4) === 0 ? "simulated" : "manual";
  const amount = rel && rand(2) === 0 ? rel.amount : (AMOUNTS[rand(AMOUNTS.length)] as bigint);
  return {
    id,
    kind,
    amount,
    installment: withInstallment ? (INSTALLMENTS[rand(3)] as InstallmentKind) : null,
    relatesTo: dangling,
    mode,
    payer: kind === "held_by_mortgagee" || kind === "released_by_mortgagee" ? "mortgagee" : "homeowner",
  };
}

const FIELDS = ["collected", "pending", "failed", "heldByMortgagee", "refunded", "reversed", "simulated", "invoiced", "receivable", "outstanding", "overpaid"] as const;

describe("ledger properties", () => {
  it("no value goes negative, collected is the manual net, and simulated rows never count", () => {
    const rand = lcg(20271106n);
    let acceptedTotal = 0;
    const seen = new Set<string>();
    for (let run = 0; run < 300; run++) {
      const events: LedgerEvent[] = [];
      const length = 1 + rand(12);
      for (let n = 0; n < length; n++) {
        const e = candidate(rand, events, n);
        if (!applicability(e, events).ok) continue;
        events.push(e);
        acceptedTotal++;
        seen.add(e.kind);
        const s = summarize(BASE as RawLedger, events);
        for (const f of FIELDS) expect(s[f], `${f} run ${run}`).toBeGreaterThanOrEqual(0n);
        for (const k of INSTALLMENTS) expect(s.perInstallment[k].paid, `${k} paid run ${run}`).toBeGreaterThanOrEqual(0n);
        const manual = events.filter((x) => x.mode === "manual");
        const sum = (kind: LedgerEvent["kind"]) => manual.filter((x) => x.kind === kind).reduce((t, x) => t + x.amount, 0n);
        expect(s.collected).toBe(sum("settled") - sum("refund") - sum("reversal"));
        const clean = summarize(BASE as RawLedger, manual);
        for (const f of ["collected", "pending", "failed", "heldByMortgagee", "refunded", "reversed"] as const) expect(s[f], f).toBe(clean[f]);
        expect(clean.simulated).toBe(0n);
      }
    }
    expect(acceptedTotal).toBeGreaterThan(300);
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  it("with the installments unset, amounts are unknown and name MNY-7, and payout names MNY-8", () => {
    const events: LedgerEvent[] = [
      { id: "s1", kind: "settled", amount: 100_000n, installment: "deposit", relatesTo: null, mode: "manual", payer: "homeowner" },
    ];
    for (const evs of [[], events]) {
      const s = summarize({ ...BASE, installments: null }, evs);
      for (const k of INSTALLMENTS) {
        const st = s.perInstallment[k];
        for (const v of [st.amount, st.isPaid]) {
          expect(v.known).toBe(false);
          expect((v as { reason: string }).reason).toContain("MNY-7");
        }
      }
      expect(s.remainingNotInvoiced.known).toBe(false);
      expect((s.remainingNotInvoiced as { reason: string }).reason).toContain("MNY-7");
      expect(s.payout.known).toBe(false);
      expect(s.payout.reason).toContain("MNY-8");
    }
  });
});
