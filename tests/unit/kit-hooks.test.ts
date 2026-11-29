// A6: each kit hook mounted and pressed (app/kit/), with and without StrictMode's second effect run, on the tiny hook
// driver (./hook-driver.ts) in place of React. The rules are the kit rule tests' (kit-rules.test.ts); this checks that
// each hook keeps them across renders: a second press while a request is out does nothing; Retry never turns an
// unavailable list ready (its count stays unknown); the stale alert comes back after a save went through; a picked
// reason clears the errors; a refused file says so at once; a photo is uploaded only when the store confirms it.
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async () => (await import("./hook-driver")).fakeReact);

import { mountHook } from "./hook-driver";
import { useOncePerTap } from "../../app/kit/OncePerTap";
import { count, usePanel, type PanelTweak } from "../../app/kit/PanelState";
import { useStaleEdit } from "../../app/kit/StaleEdit";
import { reasonAsk, useReasonDialog } from "../../app/kit/ReasonDialog";
import { useEvidence } from "../../app/kit/EvidenceSheet";
import { useTiles, type TileState } from "../../app/kit/PhotoTile";
import { useSettingChips } from "../../app/kit/SettingChip";
import { useJobHash } from "../../app/kit/JobHash";
import { PICK_FIRST, useMapView } from "../../app/kit/MapBase";

/** A request the test settles by hand. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
/** Lets settled promises run their handlers. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

afterEach(() => vi.unstubAllGlobals());

for (const strict of [false, true]) {
  const mode = strict ? "StrictMode" : "no StrictMode";

  describe(`the kit hooks (${mode})`, () => {
    it("K5 useOncePerTap: busy until the request settles; a second press meanwhile does nothing", async () => {
      const h = mountHook(() => useOncePerTap(), { strict });
      const req = deferred();
      const create = vi.fn(() => req.promise);
      expect(h.now[1](create)).toBe(true);
      expect(h.now[0]).toBe(true);
      // The design's 450 ms is long past: still busy while the request is out.
      await new Promise((r) => setTimeout(r, 30));
      expect(h.now[1](create)).toBe(false);
      expect(h.now[1](create)).toBe(false);
      expect(create).toHaveBeenCalledOnce();
      expect(h.now[0]).toBe(true);
      req.resolve();
      await settle();
      expect(h.now[0]).toBe(false);
      // A failed request ends busy too, so the person may try again.
      const bad = deferred();
      expect(h.now[1](() => bad.promise)).toBe(true);
      bad.reject(new Error("refused"));
      await settle();
      expect(h.now[0]).toBe(false);
      // The screen goes while a request is out: nothing is written after. Counted as calls to the state setter (the
      // driver's setter itself drops a call after unmount, as React does, so a render count could not see one).
      const late = deferred();
      h.now[1](() => late.promise);
      const before = h.sets;
      h.unmount();
      late.resolve();
      await settle();
      expect(h.sets).toBe(before);
    });

    it("K2 usePanel: Retry shows loading until the read settles, and a list still unavailable stays unavailable", async () => {
      let state: PanelTweak = "unavailable";
      const read = deferred();
      const reload = vi.fn(() => read.promise);
      const h = mountHook(() => usePanel(state, false, reload), { strict });
      expect(h.now).toMatchObject({ kind: "unavailable", ready: false });
      expect(count(h.now, 0)).toBe("unknown");
      h.now.retry();
      h.now.retry();
      expect(reload).toHaveBeenCalledOnce();
      expect(h.now).toMatchObject({ kind: "loading", loading: true });
      await new Promise((r) => setTimeout(r, 30));
      expect(h.now.loading).toBe(true);
      read.resolve();
      await settle();
      expect(h.now).toMatchObject({ kind: "unavailable", unavailable: true, ready: false });
      expect(count(h.now, 0)).toBe("unknown");
      // The page's read came back with the list: the page's state says ready, and only then a count prints.
      state = "ready";
      h.now.retry();
      await settle();
      expect(h.now.ready).toBe(true);
      expect(count(h.now, 0)).toBe(0);
      h.unmount();
    });

    it("K4 useStaleEdit: the first stale Save writes nothing, again after a save went through; Reload latest restores", () => {
      const opened = { title: "On file" };
      const apply = vi.fn();
      const h = mountHook(() => useStaleEdit(opened, apply), { strict });
      const log: string[] = [];
      const write = () => log.push("wrote");
      expect(h.now.save(true, null, write)).toBe("stale");
      expect(h.now.stale).toBe(true);
      expect(log).toEqual([]);
      // Save again while the alert is up, before choosing: still the alert, still nothing written.
      expect(h.now.save(true, null, write)).toBe("stale");
      expect(h.now).toMatchObject({ stale: true, staleOk: false });
      expect(log).toEqual([]);
      h.now.keep();
      expect(h.now.save(true, null, write)).toBe("saved");
      expect(log).toEqual(["wrote"]);
      // The same mounted form, a second conflict: the alert again, nothing written.
      expect(h.now.save(true, null, write)).toBe("stale");
      expect(log).toEqual(["wrote"]);
      expect(h.now.reload()).toEqual({ title: "On file" });
      expect(apply).toHaveBeenCalledWith({ title: "On file" });
      expect(h.now.stale).toBe(false);
      expect(h.now.save(true, null, write)).toBe("saved");
      h.now.reset();
      expect(h.now.save(true, null, write)).toBe("stale");
      expect(h.now.save(false, { q: false, line: "Saving needs a connection. Nothing was saved." }, write)).toBe("refused");
      expect(log).toEqual(["wrote", "wrote"]);
    });

    it("K6 useReasonDialog: a reason is required; picking one clears the errors; typing clears the words' error", async () => {
      const done = vi.fn();
      const ask = reasonAsk({ title: "Retire job", list: ["Went with another roofer", "Other"] });
      const h = mountHook(() => useReasonDialog(ask, done), { strict });
      expect(h.now.confirm()).toBe(false);
      expect(h.now.errors).toEqual({ list: "Choose a reason." });
      expect(h.now.focus).toBe("list");
      h.now.view.list[1]!.pick();
      expect(h.now.errors).toEqual({});
      expect(h.now.focus).toBeNull();
      expect(h.now.confirm()).toBe(false);
      expect(h.now.errors).toEqual({ text: "Say what happened." });
      expect(h.now.focus).toBe("text");
      expect(h.now.view.label).toBe("What happened");
      // A listed reason: the field under it is optional, and no error is left under it.
      h.now.view.list[0]!.pick();
      expect(h.now.view.label).toBe("Note (optional)");
      expect(h.now.errors).toEqual({});
      h.now.view.list[1]!.pick();
      h.now.confirm();
      h.now.type("x".repeat(600));
      expect(h.now.errors).toEqual({});
      expect(h.now.fields.text).toHaveLength(500);
      const req = deferred();
      done.mockImplementation(() => req.promise);
      expect(h.now.confirm()).toBe(true);
      expect(h.now.confirm()).toBe(false);
      expect(done).toHaveBeenCalledOnce();
      expect(done).toHaveBeenCalledWith("Other", "x".repeat(500));
      req.resolve();
      await settle();
      expect(h.now.busy).toBe(false);
    });

    it("K7 useEvidence: a refused file says why at once; nothing is recorded without all three; saved once", () => {
      const done = vi.fn();
      const h = mountHook(() => useEvidence({ what: "Signed copy of quote v1", version: 1 }, done), { strict });
      expect(h.now.choose({ name: "q.docx", type: "application/msword", size: 10 })).toBe("This file type is not accepted.");
      expect(h.now.errors).toEqual({ file: "This file type is not accepted." });
      expect(h.now.save()).toBe(false);
      expect(h.now.errors.file).toBe("This file type is not accepted.");
      expect(h.now.focus).toBe("file");
      expect(h.now.choose({ name: "quote v1.pdf", type: "application/pdf", size: 2048 })).toBe("");
      expect(h.now.errors.file).toBeUndefined();
      expect(h.now.errors.came).toBe("Choose how it came back.");
      expect(h.now.focus).toBe("came");
      h.now.set("came", "Signed PDF returned");
      expect(h.now.errors.came).toBeUndefined();
      h.now.set("when", "Nov 14, 10:12 am");
      expect(h.now.save()).toBe(true);
      expect(h.now.save()).toBe(false);
      expect(done).toHaveBeenCalledOnce();
      expect(done).toHaveBeenCalledWith({ file: { name: "quote v1.pdf", sizeText: "2 KB" }, came: "Signed PDF returned", when: "Nov 14, 10:12 am" });
    });

    it("K9 useTiles: offline an upload fails; online it is uploaded only when the store confirms; Retake keeps the first, with Undo", async () => {
      type T = { id: string; subject: string; state: TileState };
      const start: T[] = [{ id: "a", subject: "front", state: "phone" }];
      let offline = true;
      const ok = deferred<boolean>();
      const send = vi.fn((_t: T) => ok.promise);
      const h = mountHook(() => useTiles(start, offline, send), { strict });
      h.now.upload(h.now.tiles[0]!);
      expect(h.now.tiles[0]!.state).toBe("failed");
      expect(send).not.toHaveBeenCalled();
      offline = false;
      h.now.retake(h.now.tiles[0]!, "b"); // a render with the connection back
      h.now.upload(h.now.tiles[0]!);
      expect(h.now.tiles[0]!.state).toBe("uploading");
      ok.resolve(true);
      await settle();
      expect(h.now.tiles.map((t) => [t.id, t.subject, t.state])).toEqual([
        ["a", "front", "uploaded"],
        ["b", "front, retake", "phone"],
      ]);
      const undo = h.now.retake(h.now.tiles[0]!, "c");
      expect(h.now.tiles).toHaveLength(3);
      undo();
      expect(h.now.tiles.map((t) => t.id)).toEqual(["a", "b"]);
      send.mockImplementation(() => Promise.resolve(false));
      h.now.upload(h.now.tiles[1]!);
      await settle();
      expect(h.now.tiles[1]!.state).toBe("failed");
    });

    it("K1 useSettingChips: unknown chips, and the popover's open setting", () => {
      const rows = [{ id: "CLK-10", name: "Price valid for", who: "carson", status: "Unset" }];
      const h = mountHook(() => useSettingChips(rows, (s) => (s.id || s.name).replace("-", ""), () => false), { strict });
      expect(h.now.chips.CLK10!.label).toBe("unknown · Price valid for · CLK-10 · carson");
      h.now.chips.CLK10!.open();
      expect(h.now.open).toEqual({ key: "CLK10", here: "" });
      h.now.openFor("CLK10", "Holds the quote's price-hold date.");
      expect(h.now.open).toEqual({ key: "CLK10", here: "Holds the quote's price-hold date." });
      h.now.close();
      expect(h.now.open).toBeNull();
    });

    it("K12 useJobHash: reads the address again on each hash change; an unknown job falls back", () => {
      const fns = new Set<() => void>();
      const loc = { hash: "#job=P-1036&tab=quote" };
      vi.stubGlobal("window", { location: loc, addEventListener: (_n: string, f: () => void) => fns.add(f), removeEventListener: (_n: string, f: () => void) => fns.delete(f) });
      const h = mountHook(() => useJobHash((id) => id === "P-1036" || id === "P-1039", "P-1039"), { strict });
      expect(h.now).toMatchObject({ job: "P-1036", tab: "quote" });
      loc.hash = "#job=P-9999&s=track";
      for (const f of fns) f();
      expect(h.now).toMatchObject({ job: "P-1039", s: "track" });
      h.unmount();
      expect(fns.size).toBe(0);
    });

    it("K17 useMapView: zoom kept to three levels; a zoom or a move clears the status message", () => {
      const h = mountHook(() => useMapView(), { strict });
      h.now.zoomIn();
      h.now.say(PICK_FIRST);
      expect(h.now.view.msg).toBe(PICK_FIRST);
      h.now.zoomOut();
      expect(h.now.view).toMatchObject({ z: 0, msg: "", cur: null });
      for (let i = 0; i < 4; i++) h.now.zoomIn();
      expect(h.now.view.z).toBe(2);
      h.now.pick("b-1");
      h.now.say("No building here. Tap a dot, or zoom out.");
      h.now.move({ cx: 10, cy: 20 });
      expect(h.now.view).toMatchObject({ cx: 10, cy: 20, msg: "", cur: "b-1" });
    });
  });
}
