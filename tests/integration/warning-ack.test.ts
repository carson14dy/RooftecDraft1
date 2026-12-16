import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { requireAcknowledged, warningStates, type Subject, type Warning } from "../../server/warnings";
import { createWorld, hasDatabase, newProject, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// legal1 (migration 341): a warning asks for an Acknowledge and never stops the action. Synthetic data only.

describe.skipIf(!hasDatabase)("legal1: acknowledge warnings", () => {
  let w: World;
  let subject: Subject;
  beforeAll(async () => {
    w = await createWorld();
    const p = await newProject(w, w.ownerA, "1 Synthetic Way");
    subject = { table: "project", id: p.projectId, projectId: p.projectId };
  });
  afterAll(async () => w?.close());

  const warn = (n: number): Warning => ({ key: "test.notice_not_given", text: `The notice was not given (${n} days).`, values: { days: n } });
  const attempt = (warnings: Warning[], body: unknown, s: Subject = subject) => asMember(w, w.ownerA, (c) => requireAcknowledged(c, s, warnings, body));
  const refused = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return e as HttpError;
    }
    throw new Error("expected a refusal");
  };
  const rows = () => w.pool.query("select * from warning_ack where subject_id = $1", [subject.id]).then((r) => r.rows);

  it("answers 409 acknowledge_required with every warning, and records nothing, when not acknowledged", async () => {
    const e = await refused(attempt([warn(1)], {}));
    expect(e.status).toBe(409);
    expect(e.code).toBe("acknowledge_required");
    expect(e.message).toBe("The notice was not given (1 days).");
    const list = e.extra.warnings as Array<{ key: string; fingerprint: string; acknowledged: unknown }>;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ key: "test.notice_not_given", acknowledged: null });
    expect(list[0]!.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await rows()).toHaveLength(0);
  });

  it("passes once the fingerprint is named, writes the row with actor and time, and later calls pass without naming it", async () => {
    const fp = ((await refused(attempt([warn(2)], {}))).extra.warnings as Array<{ fingerprint: string }>)[0]!.fingerprint;
    const done = await attempt([warn(2)], { acknowledge: [fp] });
    expect(done).toHaveLength(1);
    expect(done[0]!.acknowledged).toMatchObject({ by: expect.any(String) });
    const r = await rows();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ warning_key: "test.notice_not_given", subject_table: "project", fingerprint: fp, acknowledged_by: w.ownerA.userId, project_id: subject.id });
    expect(r[0].warning_values).toEqual({ days: 2 });
    expect(r[0].acknowledged_at).toBeInstanceOf(Date);
    // the same facts are not asked twice
    expect((await attempt([warn(2)], {}))[0]!.acknowledged).not.toBeNull();
    expect(await rows()).toHaveLength(1);
  });

  it("asks again when the facts change, and ignores a fingerprint that matches no current warning", async () => {
    const e = await refused(attempt([warn(3)], { acknowledge: ["0".repeat(64)] }));
    expect(e.code).toBe("acknowledge_required");
    expect((e.extra.warnings as Array<{ acknowledged: unknown }>)[0]!.acknowledged).toBeNull();
    const bad = await refused(attempt([warn(3)], { acknowledge: "nope" }));
    expect(bad.status).toBe(400);
  });

  it("with several warnings, one still pending is a 409 and nothing is kept", async () => {
    const two = [warn(10), { key: "test.other", text: "Another thing is not set.", values: {} }];
    const first = (await refused(attempt(two, {}))).extra.warnings as Array<{ fingerprint: string }>;
    const e = await refused(attempt(two, { acknowledge: [first[0]!.fingerprint] }));
    expect(e.message).toBe("Another thing is not set.");
    expect(await rows().then((r) => r.filter((x) => x.fingerprint === first[0]!.fingerprint))).toHaveLength(0);
    const all = await attempt(two, { acknowledge: first.map((x) => x.fingerprint) });
    expect(all.every((x) => x.acknowledged)).toBe(true);
  });

  it("is append-only, and another company cannot read it", async () => {
    await expect(w.pool.query("update warning_ack set warning_text = 'x' where subject_id = $1", [subject.id])).rejects.toThrow();
    await expect(w.pool.query("delete from warning_ack where subject_id = $1", [subject.id])).rejects.toThrow();
    await expect(w.pool.query("truncate warning_ack")).rejects.toThrow();
    const seen = await asMember(w, w.ownerB, (c) => c.query("select 1 from warning_ack"));
    expect(seen.rowCount).toBe(0);
    const mine = await asMember(w, w.ownerA, (c) => c.query("select 1 from warning_ack"));
    expect(mine.rowCount).toBeGreaterThan(0);
    const states = await asMember(w, w.ownerB, (c) => warningStates(c, subject, [warn(2)]));
    expect(states[0]!.acknowledged).toBeNull();
  });

  it("shows in the job's history with the actor's name and the sentence", async () => {
    const r = await w.request(w.ownerA, "GET", `/api/projects/${subject.id}/history`);
    expect(r.status).toBe(200);
    const row = r.body.history.find((h: { record: string }) => h.record.startsWith("Warning acknowledged"));
    expect(row).toMatchObject({ action: "added", kind: "Paperwork", whoId: w.ownerA.userId });
    expect(row.record).toContain(": ");
    expect(row.who).not.toBe("not recorded");
  });
});
