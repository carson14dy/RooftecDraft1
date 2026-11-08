import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { canResume, type InboundView, recordOutcome, resumeOutcome, scheduleRequest, waitLine, waitText } from "../../app/components/payments/payments-view";
import { WaitingCard } from "../../app/components/payments/WaitingCard";
import { waiting } from "./t14-payments-fixtures";

// T14 review F4 (client part) and F17 (client part). F4: every reason the server now reports for a waiting row has
// words, the server's one-sentence detail prints under it, Resume appears only on rows it can move, and a 2xx answer
// that did not apply the entry ("waiting") is said in words by the Record and Resume forms instead of passing as
// success. F17: the schedule form sends the schedule it saw (expectedCurrentScheduleId), so two Owners entering
// schedules at once get 409 schedule_moved instead of a silent supersede.

const noop = () => {};
const render = (w: InboundView[]) => renderToStaticMarkup(createElement(WaitingCard, { waiting: w, conflicts: [], canManage: true, onDone: noop, onConflict: noop }));
const row = (over: Partial<InboundView>): InboundView => ({ ...waiting()[0]!, ...over });

describe("F4: waiting reasons have words", () => {
  it("the reasons the server computes for the waiting list and the apply answer all have text, not a code", () => {
    for (const reason of ["not_executed", "required_fields", "no_schedule", "deposit_over_cap", "event_reused", "key_reused", "internal_figure", "not_yet_applied", "recorder_not_active"]) {
      const t = waitText(reason);
      expect(t, reason).not.toBe(reason);
      expect(t, reason).not.toMatch(/_/);
    }
    expect(waitText("no_schedule")).toContain("schedule");
    expect(waitText("required_fields")).toContain("receipt");
    expect(waitText("not_executed")).toContain("executed");
  });
  it("a known reason keeps the server's detail as its own sentence; an unknown reason with a detail shows the detail; without one it is spelt out", () => {
    expect(waitLine("no_schedule", "Enter the installment schedule first.")).toEqual({ label: waitText("no_schedule"), detail: "Enter the installment schedule first." });
    expect(waitLine("brand_new_code", "A sentence from the server.")).toEqual({ label: "A sentence from the server.", detail: null });
    expect(waitLine("brand_new_code", null)).toEqual({ label: "Not applied: brand new code", detail: null });
    expect(waitLine("toString", null).label).toBe("Not applied: toString");
  });
});

describe("F4: Resume only where it can move the row", () => {
  it("permanent refusals have no Resume; rows that can still apply keep it", () => {
    for (const r of ["exceeds_settled", "already_resolved", "already_reversed", "reversal_not_full", "wrong_related_kind", "amount_mismatch", "mode_mismatch", "event_reused", "key_reused", "deposit_over_cap", "not_executed"]) {
      expect(canResume(r), r).toBe(false);
    }
    for (const r of ["related_event", "recorder_not_active", "not_yet_applied", "no_schedule", "required_fields", "internal_figure", "something_new"]) expect(canResume(r), r).toBe(true);
  });
  it("the card hides Resume on a refused row and prints the detail sentence on a waiting one", () => {
    const refused = render([row({ reason: "exceeds_settled", detail: null })]);
    expect(refused).toContain("Refused: more than the settled amount");
    expect(refused).toContain('data-reason="exceeds_settled"');
    expect(refused).not.toContain(">Resume<");

    const needs = render([row({ reason: "required_fields", detail: "A settled payment's receipt needs the property's address on the Project." })]);
    expect(needs).toContain(waitText("required_fields"));
    expect(needs).toContain('data-testid="waiting-detail"');
    expect(needs).toContain("needs the property&#x27;s address on the Project.");
    expect(needs).toContain(">Resume<");

    const noSchedule = render([row({ reason: "no_schedule", detail: "Enter the installment schedule first." })]);
    expect(noSchedule).toContain("Enter the installment schedule first.");
    expect(noSchedule).toContain(">Resume<");
    expect(render([row({ reason: "related_event", detail: null })])).not.toContain("waiting-detail");
  });
});

describe("F4: a 2xx answer that did not apply is said in words", () => {
  it("Record it: applied is silent; waiting names the reason and points at Waiting entries", () => {
    expect(recordOutcome({ status: "applied", replayed: false })).toBeNull();
    expect(recordOutcome({ status: "waiting", waitingFor: "related_event", inboundId: "x" })).toBe("Recorded, but not applied: waiting for the entry it relates to. It is listed under Waiting entries.");
    expect(recordOutcome({ status: "waiting", waitingFor: "no_schedule" })).toContain("schedule");
    expect(recordOutcome({ status: "waiting", waitingFor: "exceeds_settled" })).toBe("Recorded, but not applied: refused: more than the settled amount. It is listed under Waiting entries.");
    expect(recordOutcome({ status: "received" })).toBe("Recorded, but not applied yet. It is listed under Waiting entries.");
    expect(recordOutcome(null)).toBeNull();
  });
  it("Resume: applied is silent; still waiting or in conflict says so", () => {
    expect(resumeOutcome({ status: "applied", paymentEventId: "p", replayed: true })).toBeNull();
    expect(resumeOutcome({ status: "waiting", reason: "required_fields" })).toBe(`Not applied: ${waitText("required_fields").charAt(0).toLowerCase()}${waitText("required_fields").slice(1)}.`);
    expect(resumeOutcome({ status: "waiting", reason: "not_executed" })).toContain("executed");
    expect(resumeOutcome({ status: "conflict", conflictsWith: "c" })).toBe("Not applied: it conflicts with an earlier entry and needs reconciliation.");
  });
  it("the forms pass the server's answer through those words (the hook shows a Notice after the reload)", () => {
    const events = readFileSync("app/components/payments/EventsCard.tsx", "utf8");
    const waitingCard = readFileSync("app/components/payments/WaitingCard.tsx", "utf8");
    const bits = readFileSync("app/components/measurements/bits.tsx", "utf8");
    expect(events).toContain("recordOutcome(");
    expect(events.match(/return recorded\(answer\);/g)?.length, "RecordForm and the row actions").toBe(2);
    expect(events).toContain("<FormNotice notice={notice} />");
    expect(waitingCard).toContain("resumeOutcome(");
    expect(waitingCard).toContain("<FormNotice notice={notice} />");
    expect(bits).toContain("outcome instanceof Notice");
  });
});

describe("F17: the schedule form sends the schedule it saw", () => {
  const amounts = { deposit: "925.00", progress: "2775.00", final: "5550.00" };
  const dueUpon = { deposit: "Signing", progress: "Tear-off complete", final: "Completion" };
  it("known schedule: its id; no schedule yet: null (the server then refuses 409 schedule_moved when another was entered)", () => {
    const known = scheduleRequest("k1", amounts, dueUpon, { final: "2026-12-01" }, { known: true, id: "s1" });
    expect(known).toEqual({ idempotencyKey: "k1", ...amounts, dueUpon, dueOn: { final: "2026-12-01" }, expectedCurrentScheduleId: "s1" });
    expect(scheduleRequest("k2", amounts, dueUpon, {}, { known: false }).expectedCurrentScheduleId).toBeNull();
    expect(Object.keys(scheduleRequest("k2", amounts, dueUpon, {}, { known: false })).sort()).toEqual(["deposit", "dueOn", "dueUpon", "expectedCurrentScheduleId", "final", "idempotencyKey", "progress"]);
  });
  it("ScheduleCard builds its body with scheduleRequest", () => {
    expect(readFileSync("app/components/payments/ScheduleCard.tsx", "utf8")).toContain("scheduleRequest(");
  });
});
