import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, execute, prepareAgreement, setS49 } from "./agreement-helpers";
import { key } from "./quote-helpers";
import { createWorld, hasDatabase, newProject, type World } from "./helpers";

// A60c: the paperwork clocks and the rule set follow the job's pinned area. Montana has no rule set: its agreement is refused with
// the reason, no clock is written, and the order gate stays held. Every value is synthetic.
describe.skipIf(!hasDatabase)("A60c: area clocks and the rule set", () => {
  let w: World;
  const api = (method: string, path: string, body?: unknown) => w.request(w.ownerA, method, `/api${path}`, body);
  const ISO = (r: { rows: Array<{ t: Date }> }) => r.rows[0]!.t.toISOString();
  const midnight = async (day: string, tz: string) => ISO(await w.pool.query("select local_midnight_after($1::date, $2) as t", [day, tz]));
  const counts = async (projectId: string) =>
    (await w.pool.query("select (select count(*)::int from agreement where project_id = $1) as a, (select count(*)::int from deadline_clock where agreement_id in (select id from agreement where project_id = $1)) as d", [projectId])).rows[0];
  const signers = (p: { owner: { projectContactId: string } }) => [{ relationship: "owner", projectContactId: p.owner.projectContactId }];
  const createBody = (p: { owner: { projectContactId: string } }) => ({
    idempotencyKey: key("agreement"),
    signers: signers(p),
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
  // The pin is set when a project is made; these tests give an approved job its area the way the insert trigger would have.
  const pin = async (projectId: string, areaId: string | null, ruleSetKey: string | null) => {
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2, rule_set_key = $3 where id = $1", [projectId, areaId, ruleSetKey]);
    await w.pool.query("alter table project enable trigger area_pin");
  };
  let priced = 0;
  let sioux = "";
  let missoula = "";

  beforeAll(async () => {
    w = await createWorld();
    await setS49(w);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("local_midnight_after follows daylight saving in Denver and Chicago", async () => {
    expect(await midnight("2027-03-13", "America/Denver")).toBe("2027-03-14T07:00:00.000Z");
    expect(await midnight("2027-03-14", "America/Denver")).toBe("2027-03-15T06:00:00.000Z");
    expect(await midnight("2027-11-06", "America/Denver")).toBe("2027-11-07T06:00:00.000Z");
    expect(await midnight("2027-11-07", "America/Denver")).toBe("2027-11-08T07:00:00.000Z");
    expect(await midnight("2027-03-13", "America/Chicago")).toBe("2027-03-14T06:00:00.000Z");
    expect(await midnight("2027-03-14", "America/Chicago")).toBe("2027-03-15T05:00:00.000Z");
    expect(await midnight("2027-11-06", "America/Chicago")).toBe("2027-11-07T05:00:00.000Z");
    expect(await midnight("2027-11-07", "America/Chicago")).toBe("2027-11-08T06:00:00.000Z");
  });

  it("a company with no areas keeps the South Dakota path", async () => {
    const p = await approvedProject(w, !priced++);
    const read = await api("GET", `/projects/${p.projectId}/agreement`);
    expect(read.body.ruleSet).toEqual({ known: true, key: "SD" });
    expect((await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, createBody(p))).status).toBe(200);
    const made = await api("POST", `/quote-versions/${p.versionId}/agreements`, createBody(p));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Chicago");
  });

  // The real pin chain, no trigger bypass: company B has the two areas as migration 180 seeds them, and a project is made at a point.
  describe("the pin set at create, from where the property is", () => {
    beforeAll(async () => {
      await w.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
         values ($1, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.73, 43.545, 11.5, st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), false, 'SD', 'us-sd-sioux-falls'),
                ($1, 'Missoula, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true, null, 'us-mt-missoula')`,
        [w.companyB],
      );
    });

    it("a Missoula point pins Missoula, Denver time and unknown rules; a Sioux Falls point pins SD", async () => {
      const areaId = async (name: string) => (await w.pool.query("select id from area where company_id = $1 and name = $2", [w.companyB, name])).rows[0].id as string;
      const pinOf = (projectId: string) => w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId]);
      const mt = await newProject(w, w.ownerB, "1 Synthetic Clark Fork Way", { lat: 46.872, lng: -113.994 });
      const mtRead = await w.request(w.ownerB, "GET", `/api/projects/${mt.projectId}`);
      expect(mtRead.body.time_zone).toBe("America/Denver");
      expect((await pinOf(mt.projectId)).rows[0]).toEqual({ area_id: await areaId("Missoula, MT"), rule_set_key: null });
      const mtAgreement = await w.request(w.ownerB, "GET", `/api/projects/${mt.projectId}/agreement`);
      expect(mtAgreement.status, JSON.stringify(mtAgreement.body)).toBe(200);
      expect(mtAgreement.body.ruleSet).toEqual({ known: false, reason: "Montana rules not set yet" });

      const sd = await newProject(w, w.ownerB, "2 Synthetic Big Sioux Way", { lat: 43.545, lng: -96.73 });
      const sdRead = await w.request(w.ownerB, "GET", `/api/projects/${sd.projectId}`);
      expect(sdRead.body.time_zone).toBe("America/Chicago");
      expect((await pinOf(sd.projectId)).rows[0]).toEqual({ area_id: await areaId("Sioux Falls, SD"), rule_set_key: "SD" });
      expect((await w.request(w.ownerB, "GET", `/api/projects/${sd.projectId}/agreement`)).body.ruleSet).toEqual({ known: true, key: "SD" });
    });
  });

  describe("a company with areas", () => {
    beforeAll(async () => {
      const ins = async (name: string, state: string, tz: string, isDefault: boolean, ruleSet: string | null) =>
        (
          await w.pool.query(
            `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
             values ($1, $2, $3, $4, -100, 45, 11, st_makeenvelope(-101, 44, -99, 46, 4326), $5, $6) returning id`,
            [w.companyA, name, state, tz, isDefault, ruleSet],
          )
        ).rows[0].id as string;
      sioux = await ins("Sioux Falls, SD", "SD", "America/Chicago", false, "SD");
      missoula = await ins("Missoula, MT", "MT", "America/Denver", true, null);
    });

    it("refuses a Missoula job's agreement with the reason, writes nothing, holds the gate, and reads unknown", async () => {
      const p = await approvedProject(w, !priced++);
      await pin(p.projectId, missoula, null);
      const preview = await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, createBody(p));
      expect(preview.status, JSON.stringify(preview.body)).toBe(409);
      expect(preview.body).toMatchObject({ error: "rule_set_unknown", message: "Montana rules not set yet" });
      const made = await api("POST", `/quote-versions/${p.versionId}/agreements`, createBody(p));
      expect(made.status).toBe(409);
      expect(made.body).toMatchObject({ error: "rule_set_unknown", message: "Montana rules not set yet" });
      expect(await counts(p.projectId)).toEqual({ a: 0, d: 0 });
      expect((await api("GET", `/projects/${p.projectId}/order-gate`)).body.allowed).toBe(false);
      const read = await api("GET", `/projects/${p.projectId}/agreement`);
      expect(read.body.ruleSet).toEqual({ known: false, reason: "Montana rules not set yet" });
      expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Denver");
      // The pin does not follow the default: moving it to Sioux Falls changes nothing for this job.
      await w.pool.query("update area set is_default = false where id = $1", [missoula]);
      await w.pool.query("update area set is_default = true where id = $1", [sioux]);
      expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Denver");
      expect((await api("GET", `/projects/${p.projectId}/agreement`)).body.ruleSet.known).toBe(false);
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements`, createBody(p))).status).toBe(409);
    });

    it("refuses a job with no area", async () => {
      const p = await approvedProject(w, !priced++);
      for (const path of ["/agreements/preview", "/agreements"]) {
        const r = await api("POST", `/quote-versions/${p.versionId}${path}`, createBody(p));
        expect(r.status, path).toBe(409);
        expect(r.body).toMatchObject({ error: "rule_set_unknown", message: "This job has no area yet, so its rules are unknown" });
      }
      expect(await counts(p.projectId)).toEqual({ a: 0, d: 0 });
      expect((await api("GET", `/projects/${p.projectId}/agreement`)).body.ruleSet).toEqual({ known: false, reason: "This job has no area yet, so its rules are unknown" });
    });

    it("refuses to execute a draft whose job is pinned unknown, with no clock written", async () => {
      const p = await approvedProject(w, !priced++);
      await pin(p.projectId, sioux, "SD");
      const draft = await prepareAgreement(w, p.versionId, signers(p));
      // The job's pin is unknown after the draft was prepared (a draft from before the check, or a changed pin): execute refuses first.
      await pin(p.projectId, missoula, null);
      const r = await execute(w, draft, p.owner);
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body).toMatchObject({ error: "rule_set_unknown", message: "Montana rules not set yet" });
      expect(await counts(p.projectId)).toEqual({ a: 1, d: 0 });
      expect((await w.pool.query("select state, execution_key from agreement where id = $1", [draft.id])).rows[0].execution_key).toBeNull();
    });

    it("a Sioux Falls job works as before", async () => {
      const p = await approvedProject(w, !priced++);
      await pin(p.projectId, sioux, "SD");
      expect((await api("GET", `/projects/${p.projectId}/agreement`)).body.ruleSet).toEqual({ known: true, key: "SD" });
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements/preview`, createBody(p))).status).toBe(200);
      const body = createBody(p);
      const made = await api("POST", `/quote-versions/${p.versionId}/agreements`, body);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      // The same request again replays.
      expect((await api("POST", `/quote-versions/${p.versionId}/agreements`, body)).status).toBe(200);
      expect((await api("GET", `/projects/${p.projectId}`)).body.time_zone).toBe("America/Chicago");
    });
  });
});
