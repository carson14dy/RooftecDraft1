import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// A60b part 1: a lead takes the area the user worked in only when its point and state place it nowhere; the geocode route refuses another company's area.
describe.skipIf(!hasDatabase)("A60b: area on lead create and geocode", () => {
  let w: World;
  let missoulaA: string;
  let sfA: string;
  let areaB: string;
  const addAreas = async (company: string) => {
    const ids: Record<string, string> = {};
    for (const [name, state, box, tz] of [
      ["Missoula, MT", "MT", [-114.75, 45.95, -113.65, 48.45], "America/Denver"],
      ["Sioux Falls, SD", "SD", [-97.05, 43.35, -96.45, 43.75], "America/Chicago"],
    ] as const) {
      const rule = state === "SD" ? "SD" : null;
      ids[name] = (await w.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, rule_set_key, data_region_key)
         values ($1, $2, $3, $4, $5, $6, 11, st_makeenvelope($7, $8, $9, $10, 4326), $11, $12) returning id`,
        [company, `${name} A60b`, state, tz, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2, ...box, rule, state === "SD" ? "us-sd-sioux-falls" : "us-mt-missoula"],
      )).rows[0].id as string;
    }
    return ids;
  };
  beforeAll(async () => {
    w = await createWorld();
    // The world's companies were made after the migration, so they have no areas until given these.
    const a = await addAreas(w.companyA);
    missoulaA = a["Missoula, MT"]!;
    sfA = a["Sioux Falls, SD"]!;
    areaB = (await addAreas(w.companyB))["Missoula, MT"]!;
  }, 120_000);
  afterAll(async () => w?.close());

  const lead = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "phone_call",
    nextAction: "Call back",
    nextActionDue: "2026-12-20",
    ...over,
  });
  const areaOf = async (projectId: string) => (await w.pool.query("select area_id, rule_set_key from project where id = $1", [projectId])).rows[0] as { area_id: string | null; rule_set_key: string | null };

  it("a typed address with no point takes the chosen area when the state places it nowhere", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ areaId: missoulaA, property: { addressLine: "12 Chosen Area Ln A60b", city: "Missoula", state: "XX" } }));
    expect(r.status).toBe(201);
    expect(await areaOf(r.body.project.id)).toEqual({ area_id: missoulaA, rule_set_key: null });
  });

  it("a point inside another area wins over the chosen one", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ areaId: missoulaA, property: { addressLine: "13 Point Wins Ln A60b", lat: 43.55, lng: -96.7, state: "SD" } }));
    expect(r.status).toBe(201);
    expect(await areaOf(r.body.project.id)).toEqual({ area_id: sfA, rule_set_key: "SD" });
  });

  it("no area chosen and nothing places it: unknown, not the default area", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "14 Unknown Ln A60b", state: "XX" } }));
    expect(r.status).toBe(201);
    expect((await areaOf(r.body.project.id)).area_id).toBeNull();
  });

  it("another company's area, or a non-uuid, is refused 400", async () => {
    for (const areaId of [areaB, "not-a-uuid", 7]) {
      const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ areaId, property: { addressLine: "15 Refused Ln A60b" } }));
      expect(r.status).toBe(400);
      expect(r.body.error).toBe("invalid");
    }
  });

  it("an existing property is not retagged", async () => {
    const first = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "16 Reuse Ln A60b", state: "XX" } }));
    const again = await w.request(w.ownerA, "POST", "/api/projects", lead({ areaId: missoulaA, workType: "repair", property: { addressLine: "16 Reuse Ln A60b", state: "XX" } }));
    expect(again.body.propertyReused).toBe(true);
    expect((await w.pool.query("select area_id from property where id = $1", [first.body.project.property_id])).rows[0].area_id).toBeNull();
  });

  it("GET /api/geocode refuses another company's area and an invalid one", async () => {
    expect((await w.request(w.ownerA, "GET", `/api/geocode?q=123+Main+St&area=${areaB}`)).status).toBe(400);
    expect((await w.request(w.ownerA, "GET", "/api/geocode?q=123+Main+St&area=nope")).status).toBe(400);
  });
});
