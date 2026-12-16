import { randomBytes, randomUUID } from "node:crypto";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LEAD_SOURCES } from "../../packages/domain/src/leads";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// Owner finish: the Owner renames, adds, retires and restores lead sources (GET/POST/PATCH /api/lead-sources, migration 191). Since migration 280
// (owner 10) every company starts with the 13 built-ins stored at revision 1, and a project stores its source's key in project.lead_source.
// Synthetic data only. Needs a database (the CI database job runs it).
describe.skipIf(!hasDatabase)("Owner finish: lead sources", () => {
  let w: World;
  let pm: Member;
  let street = 100;
  const list = async (m: Member = w.ownerA) => (await w.request(m, "GET", "/api/lead-sources")).body.sources as { key: string; label: string; builtIn: boolean; retired: boolean; revision: number; projects: number }[];
  const entry = async (key: string) => (await list()).find((e) => e.key === key)!;
  const add = (label: unknown, key?: string, m: Member = w.ownerA) => w.request(m, "POST", "/api/lead-sources", { label, ...(key ? { key } : {}) });
  const patch = (key: string, body: Record<string, unknown>, m: Member = w.ownerA) => w.request(m, "PATCH", `/api/lead-sources/${key}`, body);
  const lead = (source: string, other?: string) => ({
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: source, ...(other ? { leadSourceOther: other } : {}), nextAction: "Call back", nextActionDue: "2026-12-20",
    property: { addressLine: `${street++} Source Test Ave`, city: "Sioux Falls" },
  });
  const make = (source: string, other?: string, m: Member = w.ownerA) => w.request(m, "POST", "/api/projects", lead(source, other));
  const auditRows = async (key: string) => (await w.pool.query("select action from audit_event where table_name = 'company_lead_source' and company_id = $2 and (after ->> 'key' = $1 or before ->> 'key' = $1) order by id", [key, w.companyA])).rows.map((r) => r.action);
  const newKey = () => `custom_${randomBytes(6).toString("hex")}`;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm-olsrc@company-a.test");
  }, 120_000);
  afterAll(async () => w?.close());

  it("reads the 13 built-ins, in order, each stored for the company at revision 1 by nobody (migration 280)", async () => {
    const before = await list();
    expect(before.map((e) => [e.key, e.label])).toEqual(Object.entries(LEAD_SOURCES));
    expect(before.every((e) => e.builtIn && !e.retired && e.revision === 1)).toBe(true);
    expect((await w.pool.query("select count(*)::int as n, count(created_by)::int as people from company_lead_source where company_id = $1", [w.companyA])).rows[0]).toEqual({ n: 13, people: 0 });
  });

  it("adds a source with a generated key, and a repeat of the same key and name answers the same source", async () => {
    const r = await add("  Home show ");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.source).toMatchObject({ label: "Home show", builtIn: false, retired: false, revision: 1 });
    expect(r.body.source.key).toMatch(/^custom_[0-9a-f]{12}$/);
    const key = newKey();
    expect((await add("Trade fair", key)).status).toBe(201);
    const again = await add("Trade fair", key);
    expect([again.status, again.body.replayed]).toEqual([200, true]);
    expect((await add("A different name", key)).status).toBe(409);
    expect((await list()).filter((e) => !e.builtIn).map((e) => e.label)).toEqual(["Home show", "Trade fair"]);
    expect(await auditRows(key)).toEqual(["insert"]);
  });

  it("two presses at once: the same key and name answers 200 replayed for the loser, the same key with another name stays 409", async () => {
    const key = newKey();
    const [a, b] = await Promise.all([add("Open house", key), add("Open house", key)]);
    expect([a.status, b.status].sort(), JSON.stringify([a.body, b.body])).toEqual([200, 201]);
    expect([a, b].find((r) => r.status === 200)!.body).toMatchObject({ replayed: true, source: { key, label: "Open house" } });
    const key2 = newKey();
    const [c, d] = await Promise.all([add("Billboard", key2), add("Billboard two", key2)]);
    expect([c.status, d.status].sort(), JSON.stringify([c.body, d.body])).toEqual([201, 409]);
    expect((await list()).filter((e) => e.key === key || e.key === key2)).toHaveLength(2);
  });

  it("two tabs at the same revision renaming the same built-in: one stores it, the other answers 409 stale_revision (not a name clash)", async () => {
    const before = await entry("referral");
    expect(before.revision).toBe(1);
    const [a, b] = await Promise.all([
      patch("referral", { label: "Friend tip", revision: 1 }),
      patch("referral", { label: "Neighbour tip", revision: 1 }),
    ]);
    expect([a.status, b.status].sort(), JSON.stringify([a.body, b.body])).toEqual([200, 409]);
    expect([a, b].find((r) => r.status === 409)!.body.error).toBe("stale_revision");
    expect((await entry("referral")).revision).toBe(2);
  });

  it("refuses a blank, too long or duplicate name (any case, built-ins included) and a made-up key", async () => {
    for (const label of ["", "   ", undefined, "x".repeat(61), "home SHOW", "phone call", "Other"]) {
      const r = await add(label);
      expect([r.status, r.body.error], String(label)).toEqual([400, "invalid"]);
    }
    expect((await add("Fine name", "custom_nothex")).status).toBe(400);
    expect((await add("Fine name", "phone_call")).status).toBe(400);
    expect((await add("x".repeat(60))).status).toBe(201);
  });

  it("renames a built-in (its key stays), and the old name is free again", async () => {
    const before = await entry("ad");
    const r = await patch("ad", { label: "Advertising", revision: before.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.source).toMatchObject({ key: "ad", label: "Advertising", builtIn: true, revision: 2 });
    expect((await list()).map((e) => e.key).slice(0, 13)).toEqual(Object.keys(LEAD_SOURCES));
    expect((await add("Ad")).status).toBe(201);
    expect((await patch("ad", { label: "Phone call", revision: 2 })).status).toBe(400);
    expect(await auditRows("ad")).toEqual(["insert", "update"]);
    expect((await patch("ad", { label: "Ads", revision: 2 })).status).toBe(200);
    expect(await auditRows("ad")).toEqual(["insert", "update", "update"]);
  });

  it("answers 409 on a stale revision and 404 on an unknown key, and wants a revision", async () => {
    const e = await entry("ad");
    expect((await patch("ad", { label: "Stale", revision: e.revision - 1 })).status).toBe(409);
    expect((await patch("ad", { label: "Stale" })).status).toBe(400);
    expect((await patch("nope", { label: "X", revision: 0 })).status).toBe(404);
    expect((await patch("ad", { revision: e.revision })).status).toBe(400);
    expect((await entry("ad")).label).toBe("Ads");
  });

  it("retires and restores a source, keeps its name, and never retires Other (it may be renamed)", async () => {
    const e = await entry("yard_sign");
    const r = await patch("yard_sign", { retired: true, revision: e.revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.source).toMatchObject({ retired: true, label: "Yard sign" });
    const row = (await w.pool.query("select retired_at, retired_by from company_lead_source where key = 'yard_sign' and company_id = $1", [w.companyA])).rows[0];
    expect(row.retired_at).not.toBeNull();
    expect(row.retired_by).toBe(w.ownerA.userId);
    const back = await patch("yard_sign", { retired: false, revision: r.body.source.revision });
    expect(back.body.source).toMatchObject({ retired: false });
    expect((await w.pool.query("select retired_at, retired_by from company_lead_source where key = 'yard_sign' and company_id = $1", [w.companyA])).rows[0]).toEqual({ retired_at: null, retired_by: null });
    // A restore of a source nobody changed is no change.
    expect((await patch("phone_call", { retired: false, revision: 1 })).body.unchanged).toBe(true);
    // Retiring Other warns (it is where a lead with no named source goes) and goes through once acknowledged (Carson, 2026-12-16).
    const other = await patch("other", { retired: true, revision: 1 });
    expect([other.status, other.body.error]).toEqual([409, "acknowledge_required"]);
    expect(other.body.warnings.map((x: { key: string }) => x.key)).toEqual(["lead_source.retire_other"]);
    expect((await w.pool.query("select retired_at from company_lead_source where key = 'other' and company_id = $1", [w.companyA])).rows).toEqual([{ retired_at: null }]);
    expect((await patch("other", { label: "Something else", revision: 1 })).status).toBe(200);
    expect((await patch("other", { label: "Other", revision: 2 })).status).toBe(200);
    expect(await auditRows("yard_sign")).toEqual(["insert", "update", "update"]);
    // The database no longer holds that line (migration 362): the owner's own update passes (and is put back, for the tests after this one).
    await w.pool.query("update company_lead_source set retired_at = now(), retired_by = $1 where key = 'other' and company_id = $2", [w.ownerA.userId, w.companyA]);
    expect((await w.pool.query("select retired_at is not null as r from company_lead_source where key = 'other' and company_id = $1", [w.companyA])).rows).toEqual([{ r: true }]);
    await w.pool.query("update company_lead_source set retired_at = null, retired_by = null where key = 'other' and company_id = $1", [w.companyA]);
  });

  it("is the Owner's or an Admin's alone: other roles read the list and are refused every write", async () => {
    for (const m of [pm, w.estimatorA, w.crewA]) {
      expect((await list(m)).length).toBeGreaterThanOrEqual(13);
      expect((await add("Nope", undefined, m)).status).toBe(403);
      expect((await patch("ad", { label: "Nope", revision: 2 }, m)).status).toBe(403);
    }
    expect((await w.request(null, "GET", "/api/lead-sources")).status).toBe(401);
  });

  it("refuses every write while the Owner views as another role", async () => {
    expect((await w.request(w.ownerA, "POST", "/api/view-as", { membershipId: pm.membershipId })).status).toBe(200);
    try {
      const a = await add("While viewing");
      expect([a.status, String(a.body.message)]).toEqual([403, expect.stringMatching(/read only$/)]);
      expect((await patch("ad", { label: "While viewing", revision: 2 })).status).toBe(403);
    } finally {
      await w.request(w.ownerA, "DELETE", "/api/view-as");
    }
    expect((await entry("ad")).label).toBe("Ads");
  });

  it("keeps one company's list out of another's", async () => {
    expect((await list(w.ownerB)).filter((e) => !e.builtIn)).toEqual([]);
    expect((await list(w.ownerB)).find((e) => e.key === "ad")!.label).toBe("Ad");
    expect((await patch("ad", { label: "Not yours", revision: 1 }, w.ownerB)).status).toBe(200); // B's own first change to its own Ad
    expect((await entry("ad")).label).toBe("Ads");
  });

  describe("on leads", () => {
    let homeShow: string;
    let projectId: string;
    beforeAll(async () => {
      homeShow = (await list()).find((e) => e.label === "Home show")!.key;
    });

    it("stores a built-in as before, and an added source as its own key (migration 280: no project_lead_source row)", async () => {
      const built = await make("phone_call");
      expect(built.status, JSON.stringify(built.body)).toBe(201);
      expect(built.body.project).toMatchObject({ lead_source: "phone_call", leadSourceKey: "phone_call", leadSourceLabel: "Phone call" });
      const r = await make(homeShow);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      projectId = r.body.project.id;
      expect(r.body.project).toMatchObject({ lead_source: homeShow, lead_source_other: null, leadSourceKey: homeShow, leadSourceLabel: "Home show" });
      expect((await w.pool.query("select count(*)::int as n from project_lead_source where project_id = $1", [projectId])).rows[0].n).toBe(0);
      // The project's audit row holds the key.
      expect((await w.pool.query("select after ->> 'lead_source' as k from audit_event where table_name = 'project' and record_id = $1 and action = 'insert'", [projectId])).rows).toEqual([{ k: homeShow }]);
      expect((await entry(homeShow)).projects).toBe(1);
    });

    it("refuses a made-up key, and still asks Other to be named", async () => {
      expect((await make("custom_000000000000")).status).toBe(400);
      expect((await make("nonsense")).status).toBe(400);
      expect((await make("other")).status).toBe(400);
      expect((await make("other", "Billboard")).status).toBe(201);
    });

    it("shows a rename on the old project", async () => {
      const e = await entry(homeShow);
      expect((await patch(homeShow, { label: "Home and garden show", revision: e.revision })).status).toBe(200);
      const read = await w.request(w.ownerA, "GET", `/api/projects/${projectId}`);
      expect(read.body.project ?? read.body).toMatchObject({ leadSourceKey: homeShow, leadSourceLabel: "Home and garden show" });
      const jobs = (await w.request(w.ownerA, "GET", "/api/index/jobs")).body.rows as { projectId: string; source: string }[];
      expect(jobs.find((j) => j.projectId === projectId)!.source).toBe("Home and garden show");
    });

    it("refuses a retired source at create but still reads it on the old projects", async () => {
      const e = await entry(homeShow);
      expect((await patch(homeShow, { retired: true, revision: e.revision })).status).toBe(200);
      const refused = await make(homeShow);
      // Gates 3: a retired source is a warning to acknowledge (409, nothing written), not a refusal.
      expect([refused.status, refused.body.error, refused.body.warnings[0].key]).toEqual([409, "acknowledge_required", "project.lead_source_retired"]);
      const ys = await entry("yard_sign");
      expect((await patch("yard_sign", { retired: true, revision: ys.revision })).status).toBe(200);
      expect((await make("yard_sign")).status).toBe(409);
      const read = await w.request(w.ownerA, "GET", `/api/projects/${projectId}`);
      expect(read.body.project ?? read.body).toMatchObject({ leadSourceLabel: "Home and garden show" });
      expect((await entry(homeShow)).projects).toBe(1);
      // The server's own creators keep their built-in keys, retired or not: a filed inquiry names website_form.
      expect((await patch("website_form", { retired: true, revision: 1 })).status).toBe(200);
      const inq = (await w.pool.query(
        `insert into inquiry (company_id, source_kind, address_line, city, received_at) values ($1, 'website_form', '500 Inquiry Way', 'Sioux Falls', now()) returning id`, [w.companyA],
      )).rows[0].id;
      const filed = await w.request(w.ownerA, "POST", `/api/inquiries/${inq}/file`, { workType: "replacement", nextAction: "Call", nextActionDue: "2026-12-20" });
      expect(filed.status, JSON.stringify(filed.body)).toBe(201);
      expect(filed.body.project.lead_source).toBe("website_form");
      // Restored, it can be picked again.
      expect((await patch(homeShow, { retired: false, revision: (await entry(homeShow)).revision })).status).toBe(200);
      expect((await make(homeShow)).status).toBe(201);
    });

    it("counts by the effective key: an added source is its own row, not under Other", async () => {
      const period = "?from=2020-01-01&to=2099-01-01";
      const r = await w.request(w.ownerA, "GET", `/api/counts/sources${period}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const rows = r.body.rows as { source: string; name: string; leads: number }[];
      expect(rows.slice(0, 13).map((x) => x.source)).toEqual(Object.keys(LEAD_SOURCES));
      const hs = rows.find((x) => x.source === homeShow)!;
      expect([hs.name, hs.leads]).toEqual(["Home and garden show", 2]);
      // Only the one named "Billboard" is under Other.
      expect(rows.find((x) => x.source === "other")!.leads).toBe(1);
      expect(rows.find((x) => x.source === "ad")!.name).toBe("Ads");
      expect(r.body.all.leads).toBe(rows.reduce((n, x) => n + x.leads, 0));
    });

    it("exports the key and label, and both lead-source tables", async () => {
      const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(res.status).toBe(200);
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      const projectCsv = strFromU8(files["csv/project.csv"]!);
      const header = projectCsv.split("\r\n")[0]!.split(",");
      expect(header).toEqual(expect.arrayContaining(["lead_source", "lead_source_key", "lead_source_label"]));
      expect(projectCsv).toContain(`${homeShow},Home and garden show`);
      expect(strFromU8(files["csv/company_lead_source.csv"]!)).toContain("Home and garden show");
      expect(strFromU8(files["csv/project_lead_source.csv"]!)).toMatch(/^id,company_id,project_id,source_key,created_at/);
    });

    it("takes the row away when the job is deleted for good", async () => {
      const made = await make(homeShow);
      const id = made.body.project.id as string;
      const rev = (await w.pool.query("select revision from project where id = $1", [id])).rows[0].revision;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "no_response", revision: rev })).status).toBe(200);
      expect((await w.request(w.ownerA, "POST", `/api/index/jobs/${id}/delete`, { idempotencyKey: randomUUID() })).status).toBe(201);
      const jobNumber = `P-${(await w.pool.query("select job_number from project where id = $1", [id])).rows[0].job_number}`;
      const purged = await w.request(w.ownerA, "POST", `/api/index/jobs/${id}/purge`, { idempotencyKey: randomUUID(), jobNumber });
      expect(purged.status, JSON.stringify(purged.body)).toBe(201);
      expect((await w.pool.query("select count(*)::int as n from project_lead_source where project_id = $1", [id])).rows[0].n).toBe(0);
      expect((await w.pool.query("select count(*)::int as n from project where id = $1", [id])).rows[0].n).toBe(0);
    });
  });
});
