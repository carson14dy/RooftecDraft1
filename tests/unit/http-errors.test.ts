import { describe, expect, it } from "vitest";

import { pgError } from "../../server/http";

// Database errors as the API answers them (T12 review F17): a quote trigger's conflict (RT409) reaches the client
// with the trigger's own code, the same code the route answers for the same conflict, and a message for people.

const rt409 = (message: string) => Object.assign(new Error(message), { code: "RT409" });

describe("pgError", () => {
  it("answers a trigger's RT409 with the code it names, and the rest of its text as the message", () => {
    const e = pgError(rt409("version_accepted: this project has an accepted version; changes go through a change order"));
    expect([e?.status, e?.code, e?.message]).toEqual([409, "version_accepted", "This project has an accepted version; changes go through a change order"]);
    expect(pgError(rt409("head_moved: the option's latest version is now version 3"))?.code).toBe("head_moved");
    expect(pgError(rt409("superseded: a newer version of this option exists"))?.message).toBe("A newer version of this option exists");
    expect(pgError(rt409("another_version_accepted: another version of this project is accepted"))?.code).toBe("another_version_accepted");
  });

  it("keeps 'conflict' for a trigger text with no code in front", () => {
    const e = pgError(rt409("a quote version changes only by moving to another state"));
    expect([e?.status, e?.code, e?.message]).toEqual([409, "conflict", "a quote version changes only by moving to another state"]);
    expect(pgError(rt409("conflict: a draft version cannot become accepted"))?.code).toBe("conflict");
  });

  it("answers 031's not_ready text with the line and the blocker", () => {
    const e = pgError(rt409("not_ready: crew:work_order_not_accepted"));
    expect([e?.status, e?.code, e?.message]).toEqual([409, "not_ready", "Not ready: crew (work_order_not_accepted)."]);
    expect(e?.extra).toEqual({ line: "crew", blocker: "work_order_not_accepted" });
    expect(pgError(rt409("not_ready: material_order:not_delivered"))?.message).toBe("Not ready: material order (not_delivered).");
  });

  it("answers 032's missing_stage_photo text with the stage", () => {
    const e = pgError(rt409("missing_stage_photo:decking_repairs: a synced photo of the decking_repairs stage is needed"));
    expect([e?.status, e?.code, e?.message]).toEqual([409, "missing_stage_photo", "A synced photo of the decking_repairs stage is needed"]);
    expect(e?.extra).toEqual({ stage: "decking_repairs" });
  });
});
