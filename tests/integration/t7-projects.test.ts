import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// T7 (§19): a double tap, retry or two tabs make exactly one Project (FX01, invariant 4). Plus DUP-1 and DUP-2,
// the lead source (LP1), accountability (A18), stage-1 classes, retirement (S44), timers (W1) and CG1.
describe.skipIf(!hasDatabase)("T7: idempotent lead and Project creation", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  const lead = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "phone_call",
    nextAction: "Call back with an inspection time",
    nextActionDue: "2026-11-09",
    property: { addressLine: "1420 Example Ave", city: "Sioux Falls", state: "SD", postalCode: "57105", lat: 43.5201, lng: -96.7312 },
    contact: { name: "Dana Lindqvist", phone: "605-555-0143", consentCall: true, consentText: true },
    ...over,
  });
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query(sql, params)).rows[0].n);

  describe("exactly one Project (FX01, invariant 4)", () => {
    it("a double tap with the same key returns the same Project", async () => {
      const body = lead({ property: { addressLine: "100 Double Tap Ln", city: "Sioux Falls" } });
      const first = await w.request(w.ownerA, "POST", "/api/projects", body);
      const second = await w.request(w.ownerA, "POST", "/api/projects", body);
      expect(first.status).toBe(201);
      expect(second.status).toBe(200);
      expect(second.body).toMatchObject({ created: false, reason: "same_request" });
      expect(second.body.project.id).toBe(first.body.project.id);
      expect(await count("select count(*) as n from project where idempotency_key = $1", [body.idempotencyKey])).toBe(1);
    });

    it("a burst of retries with one key makes one Project", async () => {
      const body = lead({ property: { addressLine: "200 Retry Rd", city: "Sioux Falls" } });
      const results = await Promise.all(Array.from({ length: 6 }, () => w.request(w.ownerA, "POST", "/api/projects", body)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(new Set(results.map((r) => r.body.project.id)).size).toBe(1);
      expect(await count("select count(*) as n from project p join property pr on pr.id = p.property_id where pr.address_line = '200 Retry Rd'")).toBe(1);
    });

    it("two tabs (different keys, same address and work type) make one Project and one Property", async () => {
      const tabs = Array.from({ length: 5 }, () => lead({ property: { addressLine: "300 Two Tabs Ct", city: "Sioux Falls" } }));
      const results = await Promise.all(tabs.map((b) => w.request(w.ownerA, "POST", "/api/projects", b)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.body.reason === "open_project_exists")).toHaveLength(4);
      expect(new Set(results.map((r) => r.body.project.id)).size).toBe(1);
      expect(await count("select count(*) as n from property where address_line = '300 Two Tabs Ct'")).toBe(1);
    });

    it("the same address typed differently opens the same Property", async () => {
      const a = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "400 West Spelling Avenue", unit: "Apt 2", city: "Sioux Falls" } }));
      const b = await w.request(w.ownerA, "POST", "/api/projects", lead({ workType: "repair", property: { addressLine: "400 W spelling ave.", unit: "#2", city: "sioux falls" } }));
      expect(b.status).toBe(201);
      expect(b.body.propertyReused).toBe(true);
      expect(b.body.project.property_id).toBe(a.body.project.property_id);
    });

    it("a repeat job is a second open Project only when it says so (DUP-1)", async () => {
      const first = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "500 Repeat St", city: "Sioux Falls" } }));
      const plain = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { id: first.body.project.property_id } }));
      expect(plain.body).toMatchObject({ created: false, reason: "open_project_exists" });
      const repeat = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { id: first.body.project.property_id }, repeatOf: first.body.project.id }));
      expect(repeat.status).toBe(201);
      expect(repeat.body.project.repeat_of).toBe(first.body.project.id);
    });

    it("a pin-only Property works with no address and no geocoder (FX01)", async () => {
      const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { lat: 43.55, lng: -96.7, locationSource: "manual_pin" } }));
      expect(r.status).toBe(201);
      expect(r.body.project.address_line).toBeNull();
    });
  });

  describe("duplicate warnings, never a block (DUP-2)", () => {
    it("warns about a point within 15 m and the same phone, and still creates", async () => {
      const base = await w.request(w.ownerA, "POST", "/api/projects", lead({
        property: { addressLine: "600 Near Pl", city: "Sioux Falls", lat: 43.5, lng: -96.7 },
        contact: { name: "First Person", phone: "605-555-0199" },
      }));
      expect(base.status).toBe(201);
      // about 10 m north, a different address, the same phone
      const near = await w.request(w.ownerA, "POST", "/api/projects", lead({
        property: { addressLine: "602 Near Pl", city: "Sioux Falls", lat: 43.50009, lng: -96.7 },
        contact: { name: "Second Person", phone: "(605) 555-0199" },
      }));
      expect(near.status).toBe(201);
      const kinds = near.body.warnings.map((x: { kind: string }) => x.kind).sort();
      expect(kinds).toEqual(["nearby_property", "same_phone"]);
      // about 30 m away: no nearby warning
      const far = await w.request(w.ownerA, "POST", "/api/projects", lead({
        property: { addressLine: "610 Near Pl", city: "Sioux Falls", lat: 43.50027, lng: -96.7 },
        contact: { name: "Third Person", phone: "605-555-0177" },
      }));
      expect(far.body.warnings.filter((x: { kind: string }) => x.kind === "nearby_property")).toHaveLength(0);
    });

    it("previews warnings before a create", async () => {
      const r = await w.request(w.ownerA, "GET", "/api/duplicates?addressLine=600%20Near%20Place&city=Sioux%20Falls&phone=6055550199");
      expect(r.status).toBe(200);
      expect(r.body.sameAddressPropertyId).not.toBeNull();
      expect(r.body.warnings.some((x: { kind: string }) => x.kind === "same_phone")).toBe(true);
    });
  });

  // A29: "duplicate warning while typing" is the same preview called after each keystroke. The rule stays DUP-2's exact one: the whole normalized
  // address, or the full ten-digit phone or whole email. A partial address or number matches nothing (no prefix matching: an open item for Carson).
  describe("the duplicate preview typed step by step (A29, DUP-2)", () => {
    it("matches only the whole address or the whole phone, however far along the typing is", async () => {
      const made = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "700 Typing Way", city: "Sioux Falls" }, contact: { name: "Typed Person", phone: "605-555-0188", email: "typed@example.test" } }));
      expect(made.status).toBe(201);
      const preview = async (q: string) => (await w.request(w.ownerA, "GET", `/api/duplicates?${q}`)).body;
      const typed = ["7", "700", "700 Typ", "700 Typing", "700 Typing Wa"];
      for (const address of typed) {
        expect((await preview(`addressLine=${encodeURIComponent(address)}&city=Sioux%20Falls`)).sameAddressPropertyId, address).toBeNull();
      }
      for (const address of ["700 Typing Way", "700 typing way.", "700 TYPING WAY"]) {
        expect((await preview(`addressLine=${encodeURIComponent(address)}&city=Sioux%20Falls`)).sameAddressPropertyId, address).toBe(made.body.project.property_id);
      }
      for (const digits of ["6", "605", "605555", "605555018", "(605) 555-018"]) {
        expect((await preview(`phone=${encodeURIComponent(digits)}`)).warnings, digits).toEqual([]);
      }
      expect((await preview("phone=605-555-0188")).warnings.map((x: { kind: string }) => x.kind)).toEqual(["same_phone"]);
      expect((await preview("email=typed%40example")).warnings).toEqual([]);
      expect((await preview("email=typed%40example.test")).warnings.map((x: { kind: string }) => x.kind)).toEqual(["same_email"]);
    });
  });

  describe("what every lead carries", () => {
    it("needs a lead source from the list, with a name for Other (N18-2, LP1)", async () => {
      expect((await w.request(w.ownerA, "POST", "/api/projects", lead({ leadSource: "billboard" }))).status).toBe(400);
      expect((await w.request(w.ownerA, "POST", "/api/projects", lead({ leadSource: "other" }))).status).toBe(400);
      const permit = await w.request(w.ownerA, "POST", "/api/projects", lead({ leadSource: "city_permit_record", property: { addressLine: "700 Permit Ave", city: "Sioux Falls" }, contact: undefined }));
      expect(permit.status).toBe(201);
      const neighbor = await w.request(w.ownerA, "POST", "/api/projects", lead({ leadSource: "neighbor_of_rooftec_job", property: { addressLine: "702 Permit Ave", city: "Sioux Falls" } }));
      expect(neighbor.status).toBe(201);
    });

    it("needs an accountable member, a next action and a due date (A18)", async () => {
      // Gates 3: a missing next action or due date is a warning to acknowledge (409 with the warning, nothing written), not a refusal.
      for (const over of [{ nextAction: "" }, { nextActionDue: undefined }]) {
        const asked = await w.request(w.ownerA, "POST", "/api/projects", lead(over));
        expect([asked.status, asked.body.error, asked.body.warnings[0].key]).toEqual([409, "acknowledge_required", "project.open_without_next_action"]);
      }
      expect((await w.request(w.ownerA, "POST", "/api/projects", lead({ accountableUserId: w.ownerB.userId }))).status).toBe(400);
    });

    it("stamps inquiry received, and first contact on the first answered call (W1)", async () => {
      const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "800 Timer Ln", city: "Sioux Falls" }, inquiryReceivedAt: "2026-11-05T21:42:00Z" }));
      const id = r.body.project.id;
      expect(r.body.project.inquiry_received_at).toBe("2026-11-05T21:42:00.000Z");
      expect(r.body.project.first_contact_at).toBeNull();
      await w.request(w.ownerA, "POST", `/api/projects/${id}/calls`, { outcome: "no_answer" });
      expect((await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body.first_contact_at).toBeNull();
      await w.request(w.ownerA, "POST", `/api/projects/${id}/calls`, { outcome: "answered", note: "Booked Saturday" });
      const after = await w.request(w.ownerA, "GET", `/api/projects/${id}`);
      expect(after.body.first_contact_at).not.toBeNull();
      expect(after.body.calls).toHaveLength(2);
      await expect(w.pool.query("update call_activity set note = 'x' where project_id = $1", [id])).rejects.toThrow(/append-only/);
    });
  });

  describe("stages, classes, retirement and appointments", () => {
    let id: string;
    beforeAll(async () => {
      id = (await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "900 Stage Dr", city: "Sioux Falls" } }))).body.project.id;
    });

    it("starts with eight independent stage statuses, the lead stage in progress", async () => {
      const r = await w.request(w.ownerA, "GET", `/api/projects/${id}`);
      expect(r.body.stages).toHaveLength(8);
      expect(r.body.stages[0]).toMatchObject({ key: "lead", state: "in_progress" });
      expect(r.body.stages.slice(1).every((s: { state: string }) => s.state === "not_started")).toBe(true);
    });

    it("a stage move creates no Project and no evidence (CG1, invariant 10)", async () => {
      const projects = await count("select count(*) as n from project");
      const evidence = await count("select count(*) as n from evidence");
      const stage = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body.stages.find((s: { key: string }) => s.key === "install");
      const r = await w.request(w.ownerA, "POST", `/api/projects/${id}/stages/install`, { state: "done", revision: stage.revision });
      expect(r.status).toBe(200);
      expect(await count("select count(*) as n from project")).toBe(projects);
      expect(await count("select count(*) as n from evidence")).toBe(evidence);
      const stale = await w.request(w.ownerA, "POST", `/api/projects/${id}/stages/install`, { state: "held", revision: stage.revision });
      expect(stale.status).toBe(409);
    });

    it("marks a lead dead only with a reason, and restores it with one (A18/S13)", async () => {
      let p = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
      const asked = await w.request(w.ownerA, "POST", `/api/projects/${id}/lead-class`, { leadClass: "dead", revision: p.revision });
      expect([asked.status, asked.body.warnings[0].key]).toEqual([409, "project.lead_class_without_reason"]); // Gates 3: a warning, not a refusal
      expect((await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body.lead_class).toBe("unverified");
      const dead = await w.request(w.ownerA, "POST", `/api/projects/${id}/lead-class`, { leadClass: "dead", reason: "Insurance denied the claim", revision: p.revision });
      expect(dead.body.lead_class).toBe("dead");
      expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/lead-class`, { leadClass: "active", revision: dead.body.revision })).status).toBe(409);
      const back = await w.request(w.ownerA, "POST", `/api/projects/${id}/lead-class`, { leadClass: "active", reason: "Paying cash instead", revision: dead.body.revision });
      expect(back.body.lead_class).toBe("active");
      const audit = await w.pool.query("select after->>'lead_class' as c from audit_event where record_id = $1 and table_name = 'project' order by id", [id]);
      expect(audit.rows.map((r) => r.c)).toEqual(expect.arrayContaining(["dead", "active"]));
      p = back.body;
      expect(p.lead_class_reason).toBe("Paying cash instead");
    });

    it("retires with a reason into the archive, and restores (S44)", async () => {
      const p = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
      expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "bored", revision: p.revision })).status).toBe(400);
      const retired = await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "lost_to_competitor", revision: p.revision });
      expect(retired.body.status).toBe("retired");
      const archive = await w.request(w.ownerA, "GET", "/api/projects?status=retired");
      expect(archive.body.map((x: { id: string }) => x.id)).toContain(id);
      const open = await w.request(w.ownerA, "GET", "/api/projects");
      expect(open.body.map((x: { id: string }) => x.id)).not.toContain(id);
      const restored = await w.request(w.ownerA, "POST", `/api/projects/${id}/restore`, { reason: "They called back", revision: retired.body.revision });
      expect(restored.body).toMatchObject({ status: "open", retirement_reason: null });
    });

    it("keeps appointments and encounter outcomes apart; a reschedule links the old time (CG1)", async () => {
      const appt = await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: "2026-11-07T15:00:00Z", endsAt: "2026-11-07T16:00:00Z" });
      expect(appt.body.state).toBe("proposed");
      const moved = await w.request(w.ownerA, "POST", `/api/appointments/${appt.body.id}/reschedule`, { startsAt: "2026-11-09T15:00:00Z", revision: appt.body.revision });
      expect(moved.status).toBe(201);
      expect(moved.body.rescheduled_from).toBe(appt.body.id);
      const outcome = await w.request(w.ownerA, "POST", `/api/projects/${id}/outcomes`, { kind: "lost", appointmentId: moved.body.id, note: "Went with another roofer" });
      expect(outcome.status).toBe(201);
      const detail = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
      expect(detail.appointments.map((a: { state: string; cancel_reason: string | null }) => [a.state, a.cancel_reason])).toEqual([
        ["cancelled", "rescheduled"],
        ["proposed", null],
      ]);
      expect(detail.outcomes.map((o: { kind: string }) => o.kind)).toEqual(["lost"]);
      // an outcome is not an appointment state: the new appointment is still proposed
      expect(detail.appointments[1].state).toBe("proposed");
    });
  });

  describe("tenancy and roles on the new routes (FX02)", () => {
    it("company B gets 404 on A's Projects and sees none of them", async () => {
      const a = await w.request(w.ownerA, "POST", "/api/projects", lead({ property: { addressLine: "1000 Tenant Way", city: "Sioux Falls" } }));
      const id = a.body.project.id;
      expect((await w.request(w.ownerB, "GET", `/api/projects/${id}`)).status).toBe(404);
      expect((await w.request(w.ownerB, "PATCH", `/api/projects/${id}`, { accountableUserId: w.ownerB.userId, nextAction: "x", nextActionDue: "2026-11-10", revision: 1 })).status).toBe(404);
      expect((await w.request(w.ownerB, "POST", `/api/projects/${id}/calls`, { outcome: "answered" })).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", "/api/projects")).body).toEqual([]);
      // B creating the same address gets its own Property: tenants never share one
      const b = await w.request(w.ownerB, "POST", "/api/projects", lead({ accountableUserId: w.ownerB.userId, property: { addressLine: "1000 Tenant Way", city: "Sioux Falls" } }));
      expect(b.status).toBe(201);
      expect(b.body.project.property_id).not.toBe(a.body.project.property_id);
    });

    it("Crew cannot create, read or change leads", async () => {
      expect((await w.request(w.crewA, "POST", "/api/projects", lead())).status).toBe(403);
      expect((await w.request(w.crewA, "GET", "/api/projects")).status).toBe(403);
      expect((await w.request(w.crewA, "GET", "/api/duplicates?phone=6055550143")).status).toBe(403);
    });
  });
});
