import { describe, expect, it } from "vitest";

import { resumable, runResume } from "../../app/pages/project/payments/save";

// A34d2, ticket 1: the waiting entries' "Try the waiting entries again". Synthetic data only.
const res = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const rows = [{ inboundId: "in-1", label: "Payment · $3,000.00" }, { inboundId: "in-2", label: "Payment · $500.00" }, { inboundId: "in-3", label: "Payment · $1.00" }];

describe("Resume on waiting entries", () => {
  it("offers only entries whose reason can still move (a refused entry never applies)", () => {
    expect(resumable([{ reason: "no_schedule" }, { reason: "exceeds_settled" }, { reason: "related_event" }, { reason: "not_executed" }]).map((r) => r.reason)).toEqual(["no_schedule", "related_event"]);
  });

  it("applies each entry in turn with an empty body and says the server's answer per entry; a lost reply does not stop the next", async () => {
    const calls: Array<[string, string, unknown]> = [];
    const answers: Array<() => Response> = [() => res(200, { status: "applied" }), () => res(200, { status: "waiting", reason: "no_schedule" }), () => { throw new TypeError("network"); }];
    const f = async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push([String(url), String(init?.method), JSON.parse(String(init?.body))]);
      return answers[calls.length - 1]!();
    };
    const lines = await runResume(f as typeof fetch, rows);
    expect(calls).toEqual([["/api/inbound-events/in-1/apply", "POST", {}], ["/api/inbound-events/in-2/apply", "POST", {}], ["/api/inbound-events/in-3/apply", "POST", {}]]);
    expect(lines[0]).toBe("Payment · $3,000.00 · Applied");
    expect(lines[1]).toBe("Payment · $500.00 · Not applied: waiting for the installment schedule: enter it, then resume.");
    expect(lines[2]).toBe("Payment · $1.00 · The connection dropped, so it may or may not have been saved. Try again: it will not be recorded twice.");
  });

  it("says the server's own sentence when it refuses", async () => {
    const f = async () => res(403, { message: "Only the Owner or an Admin may do this." });
    expect(await runResume(f as unknown as typeof fetch, [rows[0]!])).toEqual(["Payment · $3,000.00 · Only the Owner or an Admin may do this."]);
  });
});
