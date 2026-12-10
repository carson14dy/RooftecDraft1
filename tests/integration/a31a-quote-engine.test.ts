import { formatDollars, settingsFromConstants } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { CASH, accept, approve, approved, flat, oneSection, pdfText, prepare, prepared, syntheticFull } from "./quote-helpers";

// A31a engine: the version life of a quote and the changed-price list on its detail (plan A31a, 1.4c part 7). Synthetic settings
// reach the app only through createWorld({ engineSettings }) (D9); a custom price is set through the existing /api/rates route.

let address = 700;
const nextAddress = () => `${(address += 2)} Engine Ave`;

describe.skipIf(!hasDatabase)("A31a: the quote version's approval rules and changed-price list", () => {
  let w: World;
  let pm: Member;
  let built: BuiltRoof;
  const detail = async (m: Member, id: string) => {
    const r = await w.request(m, "GET", `/api/quote-versions/${id}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  const nameOf = async (m: Member) => (await w.pool.query<{ name: string }>('select name from auth_user where "id" = $1', [m.userId])).rows[0]!.name;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a31a-engine") });
    pm = await w.addMember(w.companyA, "project_manager", "pm-a31a@company-a.test");
    built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
  });
  afterAll(async () => w?.close());

  let early = "";
  it("lists nothing when nothing differs from the defaults", async () => {
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    early = v.version.id;
    expect(v.changedPrices).toEqual([]);
    expect((await detail(w.ownerA, early)).changedPrices).toEqual([]);
  });

  it("lets a Project manager prepare and approve their own version, and the record names them", async () => {
    const mine = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepare(w, pm, mine.projectId, { pricing: CASH });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const id = v.body.version.id;
    const r = await approve(w, pm, id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const d = await detail(pm, id);
    expect(d.version.state).toBe("approved");
    expect(d.version.prepared.userId).toBe(pm.userId);
    expect(d.version.approved.userId).toBe(pm.userId);
    const stored = await w.pool.query("select prepared_by, approved_by from estimate_version where id = $1", [id]);
    expect(stored.rows[0]).toEqual({ prepared_by: pm.userId, approved_by: pm.userId });
  });

  it("refuses approval to Sales and Crew (403)", async () => {
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    for (const m of [w.estimatorA, w.crewA]) {
      const r = await approve(w, m, v.version.id);
      expect(r.status).toBe(403);
      expect(r.body.error).toBe("forbidden"); // the role's refusal, not a job-scope one ("not_your_job")
    }
    expect((await detail(w.ownerA, v.version.id)).version.state).toBe("draft");
  });

  it("takes a typed final price (PRC-11) from the Owner or an Admin only", async () => {
    const refused = await prepare(w, pm, built.projectId, { pricing: { mode: "final-entered", total: "11111.11" } });
    expect(refused.status).toBe(403);
    const ok = await prepare(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "11111.11" } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const l = ok.body.changedPrices.find((p: { id: string }) => p.id === "PRC-11");
    expect(l).toMatchObject({ value: "$11111.11", by: await nameOf(w.ownerA), isCost: false, amountHidden: false });
    expect(typeof l.at).toBe("string");
  });

  it("gives a role whose amounts are withheld the changed-price lines with no default, value or reason (a General contractor; Sales on another rep's job)", async () => {
    const gc = await w.addMember(w.companyA, "general_contractor", "gc-a31a@company-a.test");
    const otherRep = await w.addMember(w.companyA, "estimator", "rep-a31a@company-a.test"); // the helper makes estimatorA the seller of the job
    const mine = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const typed = await prepared(w, w.ownerA, mine.projectId, { pricing: { mode: "final-entered", total: "22222.22" } });
    const full = await detail(w.ownerA, typed.version.id);
    expect(full.changedPrices.find((p: { id: string }) => p.id === "PRC-11")).toMatchObject({ value: "$22222.22", amountHidden: false });
    for (const m of [gc, otherRep]) {
      const r = await w.request(m, "GET", `/api/quote-versions/${typed.version.id}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.amountsWithheld, `${m.email} ${r.status}`).toBe(true);
      const l = r.body.changedPrices.find((p: { id: string }) => p.id === "PRC-11");
      expect(l).toMatchObject({ id: "PRC-11", by: await nameOf(w.ownerA), isCost: false, amountHidden: true });
      for (const k of ["value", "default", "reason"]) expect(l).not.toHaveProperty(k);
      expect(JSON.stringify(r.body)).not.toContain("22222");
    }
  });

  it("shows the draft's customer preview lines equal to the stored customer PDF lines", async () => {
    const mine = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, mine.projectId, { pricing: CASH });
    const draft = await detail(w.ownerA, v.version.id);
    expect(draft.customerPreview.fromStoredDocument).toBe(false);
    await approved(w, w.ownerA, v.version.id);
    const after = await detail(w.ownerA, v.version.id);
    expect(after.customerPreview.fromStoredDocument).toBe(true);
    const text = (b: { customerPreview: { lines: { text: string }[] } }) => b.customerPreview.lines.map((l) => l.text);
    // The stored preview is the PDF's own text; the draft differs only in the lines approval dates.
    const pdf = await w.fetchBytes(w.ownerA, `/api/quote-versions/${v.version.id}/document.pdf`);
    expect(flat(pdfText(pdf.bytes))).toBe(flat(after.customerPreview.lines.map((l: { text: string }) => l.text)));
    const stored = text(after);
    const drafted = text(draft);
    expect(drafted).toHaveLength(stored.length);
    const differing = drafted.map((t, i): [string, string] => [t, stored[i]!]).filter(([a, b]) => a !== b);
    for (const [a] of differing) expect(a).toMatch(/set when the quote is approved|after the quote is approved/);
    // Exactly the approval-date line and the valid-until line differ; every price, quantity and term line is the same text.
    expect(differing.length, JSON.stringify(differing)).toBe(2);
    expect(differing.map(([a]) => a).some((t) => /approv/i.test(t) && !/valid/i.test(t))).toBe(true);
    expect(differing.map(([a]) => a).some((t) => /valid|good until|hold/i.test(t))).toBe(true);
    for (const [a, b] of differing) expect(b).not.toMatch(/set when the quote is approved|after the quote is approved/);
    const money = (t: string) => t.match(/\$[\d,]+\.\d\d/g) ?? [];
    expect(drafted.flatMap(money)).toEqual(stored.flatMap(money));
  });

  it("never changes an accepted version: approve, return, void and re-accept are refused and its hash stays", async () => {
    const mine = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, mine.projectId, { pricing: CASH });
    const id = v.version.id;
    await approved(w, w.ownerA, id);
    const acc = await accept(w, w.ownerA, id);
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    const q = "select snapshot_sha256, document_sha256, state, revision, snapshot_json, view_internal from estimate_version where id = $1";
    const before = (await w.pool.query(q, [id])).rows[0];
    expect(before.state).toBe("accepted");
    const rev = (await detail(w.ownerA, id)).version.revision;
    expect((await approve(w, w.ownerA, id)).status).toBe(409);
    expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/return`, { revision: rev, reason: "Synthetic" })).status).toBe(409);
    expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${id}/void`, { revision: rev, reason: "Synthetic" })).status).toBe(409);
    expect((await accept(w, w.ownerA, id)).status).toBeGreaterThanOrEqual(400);
    expect((await w.pool.query(q, [id])).rows[0]).toEqual(before);
    const d = await detail(w.ownerA, id);
    expect(d.hashes.snapshotSha256).toBe(before.snapshot_sha256);
    expect(d.hashes.snapshotVerified).toBe(true);
  });

  describe("with custom prices", () => {
    let custom = "";
    let projectId = "";
    beforeAll(async () => {
      for (const [id, value] of [["PRC-1", "401.00"], ["LAB-1", "123.00"]] as const) {
        const r = await w.request(w.ownerA, "PUT", `/api/rates/${id}`, { value });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
      const mine = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      projectId = mine.projectId;
      custom = (await prepared(w, w.ownerA, projectId, { pricing: CASH })).version.id;
    });

    it("names who set each custom price and when, with the default and the price used", async () => {
      const d = await detail(w.ownerA, custom);
      expect(d.changedPrices.map((p: { id: string }) => p.id)).toEqual(["PRC-1", "LAB-1"]);
      const owner = await nameOf(w.ownerA);
      const rows = await w.pool.query<{ constant_id: string; created_at: Date }>("select constant_id, created_at from custom_rate where constant_id in ('PRC-1','LAB-1')");
      for (const p of d.changedPrices) {
        expect(p).toMatchObject({ by: owner, amountHidden: false });
        expect(p.at).toBe(rows.rows.find((r) => r.constant_id === p.id)!.created_at.toISOString());
        expect(p.default.known).toBe(true);
      }
      expect(d.changedPrices[0]).toMatchObject({ value: "$401.00", isCost: false });
      expect(d.changedPrices[1]).toMatchObject({ value: "$123.00", isCost: true });
    });

    it("lists a changed cost without its amounts for a role that does not read costs, and keeps who and when", async () => {
      const d = await detail(pm, custom);
      const lab = d.changedPrices.find((p: { id: string }) => p.id === "LAB-1");
      expect(lab).toMatchObject({ id: "LAB-1", isCost: true, amountHidden: true, by: await nameOf(w.ownerA) });
      expect(typeof lab.at).toBe("string");
      for (const k of ["default", "value", "reason"]) expect(lab).not.toHaveProperty(k);
      expect(JSON.stringify(lab)).not.toContain("123.00");
      // A customer price keeps its amounts for the approver.
      expect(d.changedPrices.find((p: { id: string }) => p.id === "PRC-1")).toMatchObject({ value: "$401.00", amountHidden: false });
    });

    it("leaves a version prepared before the custom prices unlisted, and stays the same on every read", async () => {
      expect((await detail(w.ownerA, early)).changedPrices).toEqual([]);
      const a = await detail(w.ownerA, custom);
      await w.request(w.ownerA, "POST", "/api/rates/LAB-1/restore", {});
      expect((await detail(w.ownerA, custom)).changedPrices).toEqual(a.changedPrices);
    });
  });
});

describe.skipIf(!hasDatabase)("A31a: the defaults reader and the origins against the real constants (no engine seam)", () => {
  let w: World;
  const nameOf = async (m: Member) => (await w.pool.query<{ name: string }>('select name from auth_user where "id" = $1', [m.userId])).rows[0]!.name;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  it("reads the default from constants.md plus the company list, never the custom price; an unset LAB-4 defaults to unknown; pitch lines keep who and when", async () => {
    const list = await w.request(w.ownerA, "PUT", "/api/settings/PRC-3", { value: "25.00" }); // a company-list row, made before the version
    expect(list.status, JSON.stringify(list.body)).toBe(201);
    const sets = [["PRC-1", "401.00"], ["LAB-2", "6.00"], ["LAB-4", { rise: "12.00", inclusive: true }]] as const;
    for (const [id, value] of sets) {
      const r = await w.request(w.ownerA, "PUT", `/api/rates/${id}`, { value });
      expect(r.status, `${id} ${JSON.stringify(r.body)}`).toBe(201);
    }
    const mine = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, mine.projectId, { pricing: CASH });
    const d = (await w.request(w.ownerA, "GET", `/api/quote-versions/${v.version.id}`)).body;
    const by = (id: string) => d.changedPrices.find((p: { id: string }) => p.id === id);
    const owner = await nameOf(w.ownerA);
    const rows = await w.pool.query<{ constant_id: string; created_at: Date }>("select constant_id, created_at from custom_rate where constant_id in ('PRC-1','LAB-2','LAB-4')");
    const at = (id: string) => rows.rows.find((r) => r.constant_id === id)!.created_at.toISOString();
    const recorded = settingsFromConstants(); // the constants.md defaults, never typed here
    expect(by("PRC-1")).toMatchObject({ default: { known: true, value: `$${formatDollars(recorded.basePerSquare.cash)}` }, value: "$401.00", by: owner, at: at("PRC-1") });
    // Non-money lines: the stored custom text must match the frozen snapshot's own format, or who and when would be dropped.
    expect(by("LAB-2")).toMatchObject({ default: { known: true, value: `${recorded.laborRates.schedule.threshold}/12` }, value: "6.00/12", by: owner, at: at("LAB-2") });
    const band = by("LAB-4");
    expect(band, JSON.stringify(d.changedPrices)).toMatchObject({ by: owner, at: at("LAB-4") });
    expect(band.default.known).toBe(false);
    expect(typeof band.default.reason).toBe("string");
  });
});
