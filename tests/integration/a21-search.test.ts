import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A21: the search's "notes" group holds the caller's own notes only. Every value is synthetic.

describe.skipIf(!hasDatabase)("A21: notes in search", () => {
  let w: World;
  let pm: Member;
  const note = async (m: Member, b: Record<string, unknown>) => {
    const r = await w.request(m, "POST", "/api/tools/notes", { idempotencyKey: `note-${randomBytes(8).toString("hex")}`, ...b });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.note.id as string;
  };
  const notes = async (m: Member, q: string) => {
    const r = await w.request(m, "GET", `/api/search?q=${encodeURIComponent(q)}&in=notes`);
    expect(r.status).toBe(200);
    return r.body.groups[0].rows as Array<{ id: string; title: string; subtitle: string; href: string }>;
  };

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-notes-search@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("finds the caller's own notes by title or body, pinned first, with the href", async () => {
    const a = await note(w.ownerA, { title: "Flashing plan", body: "Kestrelwick valley detail", pinned: false });
    const b = await note(w.ownerA, { title: "Kestrelwick call list", body: "", pinned: true });
    const rows = await notes(w.ownerA, "kestrelwick");
    expect(rows.map((r) => r.id)).toEqual([b, a]);
    expect(rows[1]).toMatchObject({ title: "Flashing plan", subtitle: "Kestrelwick valley detail", href: `/tools/notes?note=${a}` });
  });

  it("treats % and _ as plain text", async () => {
    await note(w.ownerA, { title: "Half off 50% deal", body: "" });
    expect((await notes(w.ownerA, "50%")).length).toBe(1);
    expect(await notes(w.ownerA, "5_%")).toEqual([]);
  });

  it("never shows another member's note, in the same company or another", async () => {
    await note(pm, { title: "Zymurgy private", body: "" });
    await note(w.ownerB, { title: "Zymurgy other company", body: "" });
    expect(await notes(w.ownerA, "zymurgy")).toEqual([]);
    expect((await notes(pm, "zymurgy")).map((r) => r.title)).toEqual(["Zymurgy private"]);
  });

  it("gives Crew nothing", async () => {
    expect((await w.request(w.crewA, "GET", "/api/search?q=zymurgy&in=notes")).status).toBe(403);
  });
});
