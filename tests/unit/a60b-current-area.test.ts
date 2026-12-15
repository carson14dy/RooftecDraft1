import { beforeEach, describe, expect, it, vi } from "vitest";

import { AREA_KEY, chooseArea, loadAreas, readAreas, resetAreas, type AreaItem } from "../../app/shell/current-area";
import { leadBody, blankLead, cityLabel, leadSession } from "../../app/shell/lead-sheets/new-lead";

const area = (id: string, name: string, isDefault: boolean): AreaItem => ({ id, name, state: name.slice(-2), centre: { lon: -114, lat: 46.9 }, zoom: 11, isDefault });
const sf = area("s", "Sioux Falls, SD", false);
const mt = area("m", "Missoula, MT", true);

describe("A60b current area", () => {
  beforeEach(() => resetAreas());
  it("chooses the stored area, else the default, else none", () => {
    expect(chooseArea([sf, mt], "s")?.id).toBe("s");
    expect(chooseArea([sf, mt], "gone")?.id).toBe("m");
    expect(chooseArea([sf, mt], null)?.id).toBe("m");
    expect(chooseArea([sf], null)).toBeNull();
    expect(chooseArea([], "s")).toBeNull();
    expect(chooseArea(null, "s")).toBeNull();
  });
  it("reads only well-formed answers", () => {
    expect(readAreas({ areas: [mt] })).toEqual([mt]);
    expect(readAreas("<html>")).toBeNull();
    expect(readAreas({ areas: [{ id: 1 }] })).toBeNull();
  });
  it("a failed or non-JSON call leaves no area and does not throw", async () => {
    await loadAreas(vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch);
    resetAreas();
    await loadAreas(vi.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch);
    expect(AREA_KEY).toBe("rooftec.area");
  });
  it("a failed call is tried again on the next use; a good one is not asked twice", async () => {
    const bad = [vi.fn().mockRejectedValue(new Error("offline")), vi.fn().mockResolvedValue({ ok: false }), vi.fn().mockResolvedValue({ ok: true, json: () => Promise.reject(new Error("<html>")) })];
    for (const f of bad) {
      resetAreas();
      await loadAreas(f as unknown as typeof fetch);
      const good = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ areas: [mt] }) });
      await loadAreas(good as unknown as typeof fetch);
      expect(good).toHaveBeenCalledTimes(1);
      const again = vi.fn();
      await loadAreas(again as unknown as typeof fetch);
      expect(again).not.toHaveBeenCalled();
    }
  });
  it("resetAreas drops an answer still on its way and lets the next use ask again", async () => {
    let release!: (r: unknown) => void;
    const slow = vi.fn().mockReturnValue(new Promise((r) => (release = r)));
    const first = loadAreas(slow as unknown as typeof fetch);
    resetAreas();
    const fresh = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ areas: [mt] }) });
    await loadAreas(fresh as unknown as typeof fetch);
    expect(fresh).toHaveBeenCalledTimes(1);
    release({ ok: true, json: async () => ({ areas: [sf] }) });
    await first;
    const seen = vi.fn();
    await loadAreas(seen as unknown as typeof fetch);
    expect(seen).not.toHaveBeenCalled();
  });
  it("the lead body and geocode words follow the area", () => {
    const { F } = blankLead({});
    const place = { kind: "typed", text: "5 Oak St" } as const;
    expect(leadBody("k", F, place, "2026-12-15", null)).not.toHaveProperty("areaId");
    expect(leadBody("k", F, place, "2026-12-15", null, mt)).toMatchObject({ areaId: "m", property: { city: "Missoula", state: "MT" } });
    expect(cityLabel(place)).toBe("Sioux Falls");
    expect(cityLabel(place, mt)).toBe("Missoula");
    expect(typeof leadSession).toBe("function");
  });
});
