import { describe, expect, it } from "vitest";

import { createMemoryCanvassStore } from "../../app/lib/canvass-store";

const answer = () => ({
  asOf: "2026-12-12T15:00:00.000Z",
  me: { membershipId: "m1", name: "Pat", role: "sales", timeZone: "America/Chicago", licence: { onFile: true, number: "SECRET-1", expiresOn: "2027-01-01" } },
  doors: [
    { id: "d1", lat: 43.5, lng: -96.7, primaryUse: "house", status: "no_answer", statusAt: "2026-12-11T00:00:00Z", dnk: false, address: "12 S Sycamore Ave", ownerName: "X", events: [{ by: "Lee" }], dnkReason: "sign" },
    { id: "d2", lat: 43.6, lng: -96.8, status: "do_not_knock", dnk: true, address: null, mailingAddress: "PO Box 1", phone: "605" },
  ],
  total: 2,
  dnk: { ids: ["d2", "d9"], points: [{ id: "d2", lat: 43.6, lng: -96.8, reason: "x" }] },
});

describe("canvass store", () => {
  it("stores exactly the allow-listed keys, whatever the server sends", async () => {
    const s = createMemoryCanvassStore();
    const saved = await s.saveDoors(answer());
    expect(Object.keys(saved).sort()).toEqual(["asOf", "dnk", "doors", "licence", "me"]);
    expect(Object.keys(saved.me).sort()).toEqual(["membershipId", "name", "role", "timeZone"]);
    expect(Object.keys(saved.licence).sort()).toEqual(["expiresOn", "onFile"]);
    for (const d of saved.doors) expect(Object.keys(d).sort()).toEqual(["address", "dnk", "id", "lat", "lng", "status"]);
    expect(Object.keys(saved.dnk).sort()).toEqual(["ids", "points"]);
    for (const p of saved.dnk.points) expect(Object.keys(p).sort()).toEqual(["id", "lat", "lng"]);
    expect(await s.getDoors()).toEqual(saved);
    expect(JSON.stringify(saved)).not.toMatch(/SECRET|Lee|ownerName|PO Box|605|sign/);
  });

  it("clearDoors empties the snapshot", async () => {
    const s = createMemoryCanvassStore();
    await s.saveDoors(answer());
    await s.clearDoors();
    expect(await s.getDoors()).toBeNull();
  });

  it("refuses an answer with no member", async () => {
    await expect(createMemoryCanvassStore().saveDoors({ asOf: "x", doors: [] })).rejects.toThrow();
  });

  it("keeps the outbox in arrival order and removes by id", async () => {
    const s = createMemoryCanvassStore();
    const base = { membershipId: "m1", buildingId: "b", status: "no_answer", dnk: false, body: "{}", queuedAt: "t", attempts: 0, nextTryAt: null };
    await s.addOutbox({ ...base, id: "z" });
    await s.addOutbox({ ...base, id: "a" });
    expect((await s.listOutbox()).map((i) => i.id)).toEqual(["z", "a"]);
    await s.removeOutbox("z");
    expect((await s.listOutbox()).map((i) => i.id)).toEqual(["a"]);
  });
});
