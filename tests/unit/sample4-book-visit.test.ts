// Sample 4: the Lead page's Book visit, Reschedule and Cancel visit sheets (app/pages/project/lead/visit-sheet.ts, VisitSheet.tsx, Lead.tsx).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { LeadHead } from "../../app/pages/project/lead/bag";
import { NO_VISIT, saveVisit, type VisitSheet, visitFields, wallToIso, zoneWord } from "../../app/pages/project/lead/visit-sheet";
import { wordKey } from "../../app/pages/project/lead/words";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const gate = { may: { bookVisit: true } as never, viewing: false, role: "owner_admin" as const };
const visit = (o: Record<string, unknown> = {}) => ({ id: "v1", starts_at: "2026-12-16T17:00:00.000Z", ends_at: null, state: "proposed", rescheduled_from: null, cancel_reason: null, revision: 3, ...o });
const head = (appointments: unknown[] = []) => ({ id: "j1", appointments }) as unknown as LeadHead;
const sheet = (mode: VisitSheet["mode"], F: Partial<VisitSheet["F"]>): VisitSheet => ({ ...NO_VISIT, mode, F: { ...visitFields(), ...F } });
function spy(status = 200, body: unknown = {}) {
  const calls: Array<{ url: string; body: any }> = [];
  const f = (async (url: string, init: { body?: string }) => {
    calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("the typed day and time is read in the job's zone", () => {
  it("reads a Missoula (Mountain) job's 10:00 as 17:00 UTC in winter and 16:00 UTC in summer", () => {
    expect(wallToIso("2026-12-16T10:00", "America/Denver")).toBe("2026-12-16T17:00:00.000Z");
    expect(wallToIso("2026-07-16 10:00", "America/Denver")).toBe("2026-07-16T16:00:00.000Z");
  });
  it("is not Central for a Mountain job, and is Central for a Sioux Falls job", () => {
    expect(wallToIso("2026-12-16T10:00", "America/Chicago")).toBe("2026-12-16T16:00:00.000Z");
    expect(wallToIso("2026-12-16T10:00", "America/Denver")).not.toBe(wallToIso("2026-12-16T10:00", "America/Chicago"));
  });
  it("refuses what is not a day and time, an impossible date, and the hour the clocks skip", () => {
    for (const bad of ["", "tomorrow at ten", "2026-12-16", "2026-02-30T10:00", "2026-12-16T25:00"]) expect(wallToIso(bad, "America/Denver"), bad).toBeNull();
    expect(wallToIso("2026-03-08T02:30", "America/Denver")).toBeNull();
  });
  it("names the zone in the field label's word", () => {
    expect(zoneWord("America/Denver")).toBe("Mountain");
    expect(zoneWord("America/Chicago")).toBe("Central");
  });
});

describe("Book visit", () => {
  it("sends the zone's instant to the booking route and says what was booked", async () => {
    const { f, calls } = spy(201);
    const r = await saveVisit(sheet("book", { when: "2026-12-16T10:00" }), head(), f, gate, "America/Denver");
    expect(calls).toEqual([{ url: "/api/projects/j1/appointments", body: { startsAt: "2026-12-16T17:00:00.000Z" } }]);
    expect(r.kind).toBe("ok");
    expect(r.kind === "ok" && r.done).toMatch(/^Visit booked: /);
  });
  it("sends nothing and names the field when no day and time is typed", async () => {
    const { f, calls } = spy();
    const r = await saveVisit(sheet("book", {}), head(), f, gate, "America/Denver");
    expect(calls).toEqual([]);
    expect(r).toMatchObject({ kind: "errors", E: { when: "Choose the day and time of the visit." } });
  });
  it("sends nothing while the Owner views as someone else, or without the right", async () => {
    const { f, calls } = spy();
    for (const g of [{ ...gate, viewing: true }, { ...gate, may: { bookVisit: false } as never }]) {
      const r = await saveVisit(sheet("book", { when: "2026-12-16T10:00" }), head(), f, g, "America/Denver");
      expect(r.kind).toBe("refused");
    }
    expect(calls).toEqual([]);
  });
  it("shows the server's sentence on a refusal", async () => {
    const { f } = spy(409, { error: "conflict", message: "This job already has a visit." });
    expect(await saveVisit(sheet("book", { when: "2026-12-16T10:00" }), head(), f, gate, "America/Denver")).toEqual({ kind: "refused", message: "This job already has a visit." });
  });
});

describe("Reschedule", () => {
  it("sends the visit's revision and the new instant", async () => {
    const { f, calls } = spy();
    const r = await saveVisit(sheet("resched", { when: "2026-12-17T09:30" }), head([visit()]), f, gate, "America/Denver");
    expect(calls).toEqual([{ url: "/api/appointments/v1/reschedule", body: { revision: 3, startsAt: "2026-12-17T16:30:00.000Z" } }]);
    expect(r.kind === "ok" && r.done).toMatch(/^Visit moved to /);
  });
  it("meets a stale revision with the stale alert, not a refusal", async () => {
    const { f } = spy(409, { error: "stale_revision", message: "changed", details: { changedBy: "Wren", changedAt: "2026-12-16T18:00:00Z" } });
    expect(await saveVisit(sheet("resched", { when: "2026-12-17T09:30" }), head([visit()]), f, gate, "America/Denver")).toEqual({ kind: "stale", stale: { changedBy: "Wren", changedAt: "2026-12-16T18:00:00Z" } });
  });
  it("refuses when the job has no open visit (only a cancelled one)", async () => {
    const { f, calls } = spy();
    const r = await saveVisit(sheet("resched", { when: "2026-12-17T09:30" }), head([visit({ state: "cancelled" })]), f, gate, "America/Denver");
    expect(r.kind).toBe("refused");
    expect(calls).toEqual([]);
  });
});

describe("Cancel visit", () => {
  it("needs a reason and sends nothing without one", async () => {
    const { f, calls } = spy();
    const r = await saveVisit(sheet("cancel", { reason: "   " }), head([visit()]), f, gate, "America/Denver");
    expect(r).toMatchObject({ kind: "errors", E: { reason: "Say why the visit is cancelled." } });
    expect(calls).toEqual([]);
  });
  it("refuses a reason over 500 characters", async () => {
    const { f, calls } = spy();
    const r = await saveVisit(sheet("cancel", { reason: "x".repeat(501) }), head([visit()]), f, gate, "America/Denver");
    expect(r.kind).toBe("errors");
    expect(calls).toEqual([]);
  });
  it("sends the revision and the trimmed reason", async () => {
    const { f, calls } = spy();
    const r = await saveVisit(sheet("cancel", { reason: " Customer is away " }), head([visit()]), f, gate, "America/Denver");
    expect(calls).toEqual([{ url: "/api/appointments/v1/cancel", body: { revision: 3, reason: "Customer is away" } }]);
    expect(r).toEqual({ kind: "ok", done: "Visit cancelled." });
  });
});

describe("the page", () => {
  const lead = read("app/pages/project/lead/Lead.tsx");
  it("no longer sends Book visit, Reschedule or Cancel visit to the waiting line", () => {
    expect(lead).not.toMatch(/bookVisit:\s*waiting|rescheduleVisit:\s*waiting|cancelVisit:\s*waiting/);
    expect(lead).toMatch(/bookVisit: \(\) => openVisit\("book"\)/);
    expect(lead).toMatch(/rescheduleVisit: \(\) => openVisit\("resched"\)/);
    expect(lead).toMatch(/cancelVisit: \(\) => openVisit\("cancel"\)/);
    expect(lead).toMatch(/text: waiting, doNotContact: waiting/);
  });
  it("labels the field with the job's zone, never a fixed one", () => {
    const view = read("app/pages/project/lead/VisitSheet.tsx");
    expect(view).toContain('tp("Day and time, {1}", zoneWord(zone))');
    expect(view).not.toMatch(/Central/);
  });
  it("has every sentence of the sheet in both word files", () => {
    const E = en as Record<string, string>;
    const S = es as Record<string, string>;
    const known = new Set(Object.values(E));
    const bad: string[] = [];
    for (const f of ["visit-sheet.ts", "VisitSheet.tsx"]) {
      for (const m of read(`app/pages/project/lead/${f}`).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const w = JSON.parse(`"${m[1]}"`) as string;
        const k = wordKey(w);
        if (E[k] === undefined && !known.has(w)) bad.push(`en: ${w}`);
        else if (E[k] !== undefined && !S[k]) bad.push(`es: ${w}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
