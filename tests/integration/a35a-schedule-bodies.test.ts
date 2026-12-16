import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { confirmBody, dayBody, headOf, moveBody, scheduleBody } from "../../app/pages/project/materials/actions";
import type { ScheduleEntry } from "../../app/pages/project/materials/data";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// A35a: the bodies the Materials page sends to POST /api/projects/:id/schedule-entries, built by the page's own builders and sent to the real route
// and its database guard (migration 029) as the Owner and as Jaran (the General contractor), against each state of the delivery head. Synthetic only.

const plus = (day: string, n: number) => new Date(Date.parse(day + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!hasDatabase)("A35a: the page's schedule bodies against the schedule route", () => {
  let w: World;
  let jaran: Member;
  let TODAY = "";
  const roles = () => [["the Owner", w.ownerA], ["Jaran", jaran]] as const;
  const post = (m: Member, projectId: string, body: unknown) => w.request(m, "POST", `/api/projects/${projectId}/schedule-entries`, body);
  /** A fresh executed job and, when asked, its delivery head made by the page's own first-day body. */
  async function job(m: Member, head: "none" | "tentative" | "cancelled") {
    const e = await executedAt(w, "10000.00");
    let entry: ScheduleEntry | null = null;
    if (head !== "none") {
      const first = await post(m, e.projectId, dayBody(key("day"), null, plus(TODAY, 7)));
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      entry = first.body.entry;
      if (head === "cancelled") {
        const gone = await post(w.ownerA, e.projectId, { idempotencyKey: key("cx"), kind: "delivery", expectedHeadEntryId: entry!.id, startsOn: entry!.startsOn, endsOn: entry!.endsOn, status: "cancelled", rescheduleReason: "weather" });
        expect(gone.status, JSON.stringify(gone.body)).toBe(201);
        entry = gone.body.entry;
      }
    }
    return { projectId: e.projectId, entry };
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a35asch");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    TODAY = await today(w);
  }, 300_000);
  afterAll(async () => w?.close());

  for (const [who] of [["the Owner"], ["Jaran"]] as const) {
    const m = () => roles().find((r) => r[0] === who)![1];

    describe(`as ${who}`, () => {
      it("no head: the first day (head null, no reason) is 201, and a head named for nothing is schedule_moved", async () => {
        const j = await job(m(), "none");
        const bad = await post(m(), j.projectId, { ...dayBody(key("day"), null, plus(TODAY, 7)), expectedHeadEntryId: id0 });
        expect(bad.status).toBe(409);
        const ok = await post(m(), j.projectId, dayBody(key("day"), null, plus(TODAY, 7)));
        expect(ok.status, JSON.stringify(ok.body)).toBe(201);
        expect(ok.body.entry).toMatchObject({ kind: "delivery", status: "tentative", rescheduleReason: null });
      });

      it("a tentative head, the same day: the page's body carries no reason and the guard accepts it; a reason on unchanged dates is refused", async () => {
        const j = await job(m(), "tentative");
        const same = dayBody(key("day"), headOf(j.entry), j.entry!.startsOn);
        expect(same).not.toHaveProperty("rescheduleReason");
        expect((await post(m(), j.projectId, same)).status).toBe(201);
        const j2 = await job(m(), "tentative");
        const withReason = await post(m(), j2.projectId, { ...dayBody(key("day"), headOf(j2.entry), j2.entry!.startsOn), rescheduleReason: "materials" });
        expect(withReason.status).toBe(400);
        expect(JSON.stringify(withReason.body)).toContain("reschedule");
      });

      it("a tentative head, another day: a move with its reason is 201 and the entry holds the reason; without one it warns; a stale head is schedule_moved", async () => {
        const j = await job(m(), "tentative");
        const other = plus(TODAY, 9);
        const noReason = await post(m(), j.projectId, { ...moveBody(key("mv"), headOf(j.entry), other, "weather"), rescheduleReason: undefined });
        // Gates 3: the move with no reason is a warning with Acknowledge, not a refusal
        expect([noReason.status, noReason.body.error, noReason.body.warnings[0].key]).toEqual([409, "acknowledge_required", "schedule.reason_missing"]);
        const moved = await post(m(), j.projectId, moveBody(key("mv"), headOf(j.entry), other, "weather"));
        expect(moved.status, JSON.stringify(moved.body)).toBe(201);
        expect(moved.body.entry).toMatchObject({ startsOn: other, status: "tentative", rescheduleReason: "weather", supersedesId: j.entry!.id });
        const stale = await post(m(), j.projectId, moveBody(key("mv"), headOf(j.entry), plus(TODAY, 10), "weather"));
        expect(stale.status).toBe(409);
        expect(stale.body.error).toBe("schedule_moved");
      });

      it("a cancelled head: the page names it; the return needs a reason, and an old null head is schedule_moved", async () => {
        const j = await job(m(), "cancelled");
        const day = plus(TODAY, 12);
        const nullHead = await post(m(), j.projectId, moveBody(key("mv"), null, day, "weather"));
        expect(nullHead.status).toBe(409);
        expect(nullHead.body.error).toBe("schedule_moved");
        const noReason = await post(m(), j.projectId, scheduleBody({ key: key("mv"), kind: "delivery", head: headOf(j.entry), startsOn: day, endsOn: day, status: "tentative" }));
        expect([noReason.status, noReason.body.error, noReason.body.warnings[0].key]).toEqual([409, "acknowledge_required", "schedule.reason_missing"]);
        const back = await post(m(), j.projectId, moveBody(key("mv"), headOf(j.entry), day, "weather"));
        expect(back.status, JSON.stringify(back.body)).toBe(201);
        expect(back.body.entry).toMatchObject({ startsOn: day, status: "tentative", rescheduleReason: "weather" });
      });

      it("Confirm: the same dates and crew, confirmed with how, no reason: 201 on a tentative head; warned without the note (Gates 3)", async () => {
        const j = await job(m(), "tentative");
        const bare = await post(m(), j.projectId, { ...confirmBody(key("cf"), headOf(j.entry)!, "x", null), confirmationNote: undefined });
        expect([bare.status, bare.body.error, bare.body.warnings[0].key]).toEqual([409, "acknowledge_required", "schedule.confirmation_note_missing"]);
        const ok = await post(m(), j.projectId, confirmBody(key("cf"), headOf(j.entry)!, "Called the yard", null));
        expect(ok.status, JSON.stringify(ok.body)).toBe(201);
        expect(ok.body.entry).toMatchObject({ status: "confirmed", confirmationNote: "Called the yard", rescheduleReason: null });
      });
    });
  }
});

const id0 = "00000000-0000-0000-0000-000000000000";
