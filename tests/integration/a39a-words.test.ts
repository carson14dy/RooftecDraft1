import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, type World } from "./helpers";

// A39a (plan 4.1, Stage 3; rows W57, W58, W60; 1.4h): the company's changed words and each person's own language.
// Append-only changed words, who may change one, what a change may not do, history and restore, and the member's own language.
// Synthetic words only.
describe.skipIf(!hasDatabase)("A39a: changed words and each person's language", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const key = () => "k-" + randomUUID();
  const change = (m: Parameters<World["request"]>[0], body: Record<string, unknown>) => w.request(m, "POST", "/api/words", { idempotencyKey: key(), ...body });
  const changes = async (m: Parameters<World["request"]>[0]) => (await w.request(m, "GET", "/api/words")).body;

  it("a changed word shows for every member reading that language, in this company only", async () => {
    const r = await change(w.ownerA, { key: "registry.pipeline", language: "es", text: "Trabajos", note: "synthetic" });
    expect(r.status).toBe(201);
    expect(r.body.word).toMatchObject({ key: "registry.pipeline", language: "es", text: "Trabajos", note: "synthetic" });
    for (const m of [w.ownerA, w.estimatorA, w.crewA]) expect((await changes(m)).changes.es["registry.pipeline"], m.email).toBe("Trabajos");
    expect((await changes(w.ownerB)).changes.es?.["registry.pipeline"]).toBeUndefined();
    expect((await changes(w.ownerA)).changes.en["registry.pipeline"]).toBeUndefined();
  });

  it("keeps every earlier text, shows the newest, and a restore brings an earlier one back as a new row", async () => {
    const first = (await change(w.ownerA, { key: "registry.maps", language: "es", text: "Planos" })).body.word;
    const second = (await change(w.ownerA, { key: "registry.maps", language: "es", text: "Mapa grande" })).body.word;
    expect((await changes(w.estimatorA)).changes.es["registry.maps"]).toBe("Mapa grande");
    const h = await w.request(w.ownerA, "GET", "/api/words/history?key=registry.maps&language=es");
    expect(h.status).toBe(200);
    expect(h.body.file).toBe("Mapas");
    expect(h.body.history.map((x: { text: string }) => x.text)).toEqual(["Mapa grande", "Planos"]);
    const back = await w.request(w.ownerA, "POST", "/api/words/restore", { idempotencyKey: key(), key: "registry.maps", language: "es", restoresId: first.id });
    expect(back.status).toBe(201);
    expect(back.body.word).toMatchObject({ text: "Planos", restoresId: first.id });
    expect((await changes(w.crewA)).changes.es["registry.maps"]).toBe("Planos");
    expect((await w.request(w.ownerA, "GET", "/api/words/history?key=registry.maps&language=es")).body.history).toHaveLength(3);
    // The file's own word comes back the same way, as a row.
    const file = await w.request(w.ownerA, "POST", "/api/words/restore", { idempotencyKey: key(), key: "registry.maps", language: "es" });
    expect(file.body.word.text).toBe("Mapas");
    expect(second.id).not.toBe(first.id);
    // An earlier text of another word cannot be put back here.
    const other = (await change(w.ownerA, { key: "registry.reports", language: "es", text: "Resumenes" })).body.word;
    expect((await w.request(w.ownerA, "POST", "/api/words/restore", { idempotencyKey: key(), key: "registry.maps", language: "es", restoresId: other.id })).status).toBe(404);
  });

  it("refuses a change that drops a value marker, adds one, leaves the text empty, is a bare number or is not a word of the files", async () => {
    const pattern = "popups.x-held-at-unknown";
    expect((await change(w.ownerA, { key: pattern, language: "es", text: "{1} en desconocido" })).status).toBe(201);
    for (const [k, l, t, code] of [
      [pattern, "es", "retenido en desconocido", "markers"],
      [pattern, "en", "held at unknown", "markers"],
      ["registry.unknown-2", "es", "{1} desconocido", "markers"],
      ["registry.pipeline", "es", "", "empty"],
      ["registry.pipeline", "es", "   ", "empty"],
      ["registry.unknown-2", "es", "0", "number"],
      ["registry.not-entered", "en", "$0.00", "number"],
      ["registry.pipeline", "es", "x".repeat(501), "too_long"],
      ["no.such.word", "es", "x", "unknown_key"],
    ] as const) {
      const r = await change(w.ownerA, { key: k, language: l, text: t });
      expect([r.status, r.body.error], `${k} ${t}`).toEqual([code === "unknown_key" ? 404 : 400, code]);
    }
    expect((await change(w.ownerA, { key: "registry.pipeline", language: "fr", text: "x" })).status).toBe(400);
  });

  it("keeps unknown and not entered as words: they can be reworded but never made 0", async () => {
    expect((await change(w.ownerA, { key: "registry.not-entered", language: "es", text: "sin registrar" })).status).toBe(201);
    expect((await change(w.ownerA, { key: "registry.not-entered", language: "es", text: "0" })).status).toBe(400);
    expect((await changes(w.ownerA)).changes.es["registry.not-entered"]).toBe("sin registrar");
  });

  it("paperwork wording cannot be changed through this store, by the route or by the database", async () => {
    const r = await change(w.ownerA, { key: "paper.customer-signature", language: "es", text: "Firma" });
    expect([r.status, r.body.error]).toEqual([403, "paperwork"]);
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
        c.query("insert into word_change (company_id, key, language, text, idempotency_key, request_sha256) values ($1, 'paper.x', 'es', 'x', $2, $3)", [w.companyA, key(), "0".repeat(64)]),
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("only Owner/Admin changes a word: an Estimator and Crew are refused, by the route and by the database", async () => {
    for (const m of [w.estimatorA, w.crewA]) {
      expect((await change(m, { key: "registry.pipeline", language: "es", text: "Nope" })).status, m.email).toBe(403);
      expect((await w.request(m, "POST", "/api/words/restore", { idempotencyKey: key(), key: "registry.maps", language: "es" })).status, m.email).toBe(403);
      expect((await w.request(m, "GET", "/api/words/history?key=registry.maps&language=es")).status, m.email).toBe(403);
      await expect(
        withTenant(w.requests, { companyId: w.companyA, userId: m.userId }, (c) =>
          c.query("insert into word_change (company_id, key, language, text, idempotency_key, request_sha256) values ($1, 'registry.pipeline', 'es', 'x', $2, $3)", [w.companyA, key(), "0".repeat(64)]),
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }
    expect((await change(null, { key: "registry.pipeline", language: "es", text: "x" })).status).toBe(401);
    expect((await changes(w.estimatorA)).changes.es["registry.pipeline"]).toBe("Trabajos");
  });

  it("is append-only: an update, a delete and a truncate are refused, even for the database owner", async () => {
    await expect(w.pool.query("update word_change set text = 'x'")).rejects.toMatchObject({ code: "42501" });
    await expect(w.pool.query("delete from word_change")).rejects.toMatchObject({ code: "42501" });
    await expect(w.pool.query("truncate word_change")).rejects.toMatchObject({ code: "42501" });
  });

  it("answers the same request twice with the same row, and refuses the same key for another word", async () => {
    const body = { idempotencyKey: key(), key: "registry.settings", language: "es", text: "Ajustes" };
    const a = await w.request(w.ownerA, "POST", "/api/words", body);
    const b = await w.request(w.ownerA, "POST", "/api/words", body);
    expect([a.status, b.status, b.body.replayed, b.body.word.id]).toEqual([201, 200, true, a.body.word.id]);
    expect((await w.request(w.ownerA, "POST", "/api/words", { ...body, text: "Configuracion" })).status).toBe(409);
  });

  it("each member sets their own language, and no one else's", async () => {
    expect((await w.request(w.crewA, "PUT", "/api/me/language", { language: "es" })).body).toEqual({ language: "es" });
    expect((await w.request(w.crewA, "GET", "/api/me")).body.language).toBe("es");
    expect((await w.request(w.crewA, "GET", "/api/words")).body.language).toBe("es");
    for (const m of [w.ownerA, w.estimatorA, w.ownerB]) expect((await w.request(m, "GET", "/api/me")).body.language, m.email).toBe("en");
    expect((await w.request(w.estimatorA, "PUT", "/api/me/language", { language: "es" })).status).toBe(200);
    expect((await w.request(w.estimatorA, "PUT", "/api/me/language", { language: "en" })).status).toBe(200);
    for (const bad of ["fr", "", null, 4, undefined]) expect((await w.request(w.crewA, "PUT", "/api/me/language", { language: bad })).status, String(bad)).toBe(400);
    expect((await w.request(w.crewA, "PUT", "/api/me/language", { language: "es", membershipId: w.ownerA.membershipId })).status).toBe(400);
    expect((await w.request(null, "PUT", "/api/me/language", { language: "es" })).status).toBe(401);
    await w.request(w.crewA, "PUT", "/api/me/language", { language: "en" });
    expect((await w.request(w.crewA, "GET", "/api/me")).body.language).toBe("en");
    // The language is on the membership, and the audit trail names who changed it.
    const audit = await w.pool.query("select actor_user_id from audit_event where table_name = 'membership' and record_id = $1 and action = 'update' order by id desc limit 1", [w.crewA.membershipId]);
    expect(audit.rows[0].actor_user_id).toBe(w.crewA.userId);
  });

  it("a member's request SQL cannot change a membership directly (the one door is the member's own language)", async () => {
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: w.crewA.userId }, (c) => c.query("update membership set language = 'es' where id = $1", [w.ownerA.membershipId])),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
