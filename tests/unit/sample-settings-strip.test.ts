// A7a: Settings under 820 px keeps the open pane's button in view in its sideways strip, 60 ms after its logic mounts
// (the design's pgNavShow). The sample build runs that measure once the faces the page asked for have loaded
// (app/sample/office.tsx, withInstance), as the design's board has by then: measured in the fallback font, the strip
// stopped 21 px short of the design's (A7a record). The review added the #set- ring (pgRingGo) on the same footing, and
// the address after a pane button (pgGo writes the hash with replaceState, which fires no hashchange).
import { afterEach, describe, expect, it, vi } from "vitest";

import { withInstance } from "../../app/sample/office";
import type { LogicClass } from "../../app/ui/dc";

afterEach(() => vi.unstubAllGlobals());

describe("the Settings pane strip in the sample build (A7a)", () => {
  it("runs the design's own measure only after the faces have loaded, once, with its arguments", async () => {
    const calls: unknown[][] = [];
    const { default: Settings } = (await import("../../app/ui/legacy/Settings.logic")) as unknown as { default: LogicClass };
    const own = (Settings.prototype as unknown as { pgNavShow: (...a: unknown[]) => void }).pgNavShow;
    expect(typeof own, "the design's Settings logic has pgNavShow").toBe("function");
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    let layouts = 0;
    vi.stubGlobal("document", { fonts: { ready }, body: { get offsetWidth() { return ++layouts; } } });
    // The design's measure, seen through a subclass of the design logic (what the sample build wraps).
    const Probe = class extends (Settings as unknown as new (...a: unknown[]) => object) {
      pgNavShow(...a: unknown[]) {
        calls.push(a);
      }
    } as unknown as LogicClass;
    const C = withInstance(Probe) as unknown as { prototype: { pgNavShow: (...a: unknown[]) => void } };
    const self = Object.create(C.prototype) as { pgNavShow: (...a: unknown[]) => void };
    self.pgNavShow(1);
    expect(layouts, "the page is laid out first, so every face it uses is asked for").toBe(1);
    await Promise.resolve();
    expect(calls, "nothing measured while a face is loading").toEqual([]);
    loaded();
    await ready;
    await Promise.resolve();
    expect(calls).toEqual([[1]]);
  });

  it("rings a #set- row with the design's own passes only after the faces have loaded (A7a, review)", async () => {
    const calls: unknown[][] = [];
    const { default: Settings } = (await import("../../app/ui/legacy/Settings.logic")) as unknown as { default: LogicClass };
    expect(typeof (Settings.prototype as unknown as { pgRingGo?: unknown }).pgRingGo, "the design's Settings logic has pgRingGo").toBe("function");
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    vi.stubGlobal("document", { fonts: { ready }, body: { offsetWidth: 0 } });
    const Probe = class extends (Settings as unknown as new (...a: unknown[]) => object) {
      pgRingGo(...a: unknown[]) {
        calls.push(a);
      }
    } as unknown as LogicClass;
    const C = withInstance(Probe) as unknown as { prototype: { pgRingGo: (...a: unknown[]) => void } };
    Object.create(C.prototype).pgRingGo();
    await Promise.resolve();
    expect(calls, "no pass while a face is loading").toEqual([]);
    loaded();
    await ready;
    await Promise.resolve();
    expect(calls).toEqual([[]]);
  });

  it("writes the pane into the address after a pane button's own move (A7a, review)", async () => {
    const order: string[] = [];
    const { default: Settings } = (await import("../../app/ui/legacy/Settings.logic")) as unknown as { default: LogicClass };
    const Probe = class extends (Settings as unknown as new (...a: unknown[]) => object) {
      pgGo(pane: string) {
        order.push("design " + pane);
      }
    } as unknown as LogicClass;
    const C = withInstance(Probe, { onAddress: () => order.push("address") }) as unknown as { prototype: { pgGo: (p: string) => void } };
    Object.create(C.prototype).pgGo("roles");
    expect(order).toEqual(["design roles", "address"]);
  });

  it("runs neither pass once the board has unmounted, and again after it mounts again (A7a, review)", async () => {
    const calls: string[] = [];
    const { default: Settings } = (await import("../../app/ui/legacy/Settings.logic")) as unknown as { default: LogicClass };
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    vi.stubGlobal("document", { fonts: { ready }, body: { offsetWidth: 0 } });
    const Probe = class extends (Settings as unknown as new (...a: unknown[]) => object) {
      pgNavShow() {
        calls.push("nav");
      }
      pgRingGo() {
        calls.push("ring");
      }
      pgMount() {
        calls.push("mount");
      }
      pgUnmount() {
        calls.push("unmount");
      }
    } as unknown as LogicClass;
    const C = withInstance(Probe) as unknown as { prototype: Record<string, () => void> };
    const self = Object.create(C.prototype) as Record<string, () => void>;
    self.pgNavShow!.call(self);
    self.pgRingGo!.call(self);
    self.pgUnmount!.call(self);
    loaded();
    await ready;
    await Promise.resolve();
    expect(calls, "the passes that were waiting for the faces do not run after the unmount").toEqual(["unmount"]);
    self.pgMount!.call(self);
    self.pgNavShow!.call(self);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["unmount", "mount", "nav"]);
  });

  it("scrolls a chat thread to its newest message only after the faces have loaded, and not after an unmount (A7d)", async () => {
    const calls: unknown[][] = [];
    const { default: Customers } = (await import("../../app/ui/legacy/TeamHub-Customers.logic")) as unknown as { default: LogicClass };
    expect(typeof (Customers.prototype as unknown as { pgScrollEnd?: unknown }).pgScrollEnd, "the design's logic has pgScrollEnd").toBe("function");
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    let layouts = 0;
    vi.stubGlobal("document", { fonts: { ready }, body: { get offsetWidth() { return ++layouts; } } });
    const Probe = class extends (Customers as unknown as new (...a: unknown[]) => object) {
      pgScrollEnd(...a: unknown[]) {
        calls.push(a);
      }
      pgUnmount() {}
    } as unknown as LogicClass;
    const C = withInstance(Probe) as unknown as { prototype: Record<string, (...a: unknown[]) => void> };
    const self = Object.create(C.prototype) as Record<string, (...a: unknown[]) => void>;
    self.pgScrollEnd!.call(self, 7);
    expect(layouts, "the page is laid out first, so every face it uses is asked for").toBe(1);
    await Promise.resolve();
    expect(calls, "no scroll while a face is loading").toEqual([]);
    loaded();
    await ready;
    await Promise.resolve();
    expect(calls).toEqual([[7]]);
    self.pgScrollEnd!.call(self);
    self.pgUnmount!.call(self);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls, "no scroll after the unmount").toEqual([[7]]);
  });

  it("does nothing on a board without the strip", () => {
    class Plain {}
    const C = withInstance(Plain as unknown as LogicClass) as unknown as { prototype: { pgNavShow: () => void; pgRingGo: () => void; pgGo: (p: string) => void; pgMount: () => void; pgUnmount: () => void } };
    vi.stubGlobal("document", { fonts: { ready: Promise.resolve() }, body: { offsetWidth: 0 } });
    expect(() => Object.create(C.prototype).pgNavShow()).not.toThrow();
    expect(() => Object.create(C.prototype).pgRingGo()).not.toThrow();
    expect(() => (Object.create(C.prototype) as { pgScrollEnd: () => void }).pgScrollEnd()).not.toThrow();
    expect(() => Object.create(C.prototype).pgGo("roles")).not.toThrow();
    expect(() => Object.create(C.prototype).pgMount()).not.toThrow();
    expect(() => Object.create(C.prototype).pgUnmount()).not.toThrow();
  });
});
