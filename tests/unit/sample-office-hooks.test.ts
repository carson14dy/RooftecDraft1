// A7d, A7a: the Team Hub, its Customers page and the Customer panel scroll each chat thread to its newest message when their logic mounts
// (pgScrollEnd), measured a tick later. The sample build runs that scroll once the faces the page asked for have loaded
// (app/sample/office.tsx, withInstance), as the design's board has by then, and not after the board has unmounted. This was a
// case of tests/unit/sample-settings-strip.test.ts, retired with Settings' sample hooks (A50b: Settings' own are in
// tests/unit/sample-settings-client.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";

import { withInstance } from "../../app/sample/office";
import type { ShellModule } from "../../app/sample/settings-client";
import { sampleTeamHubCustomers } from "../../app/sample/teamhub-customers-design";
import type { LogicClass } from "../../app/ui/dc";

afterEach(() => vi.unstubAllGlobals());

describe("the sample frame's hooks for the Team Hub boards (A7d)", () => {
  it("scrolls a chat thread to its newest message only after the faces have loaded, and not after an unmount", async () => {
    const calls: unknown[][] = [];
    // The board's design logic moved to the sample build (logic move, 2026-12-14); it stands on the shared shell logic.
    const shell = (await import("../../app/ui/legacy/_shell.logic")) as unknown as ShellModule;
    const Customers = sampleTeamHubCustomers(shell);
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

  it("does nothing on a board without a thread", () => {
    class Plain {}
    const C = withInstance(Plain as unknown as LogicClass) as unknown as { prototype: { pgScrollEnd: () => void; pgMount: () => void; pgUnmount: () => void } };
    vi.stubGlobal("document", { fonts: { ready: Promise.resolve() }, body: { offsetWidth: 0 } });
    expect(() => Object.create(C.prototype).pgScrollEnd()).not.toThrow();
    expect(() => Object.create(C.prototype).pgMount()).not.toThrow();
    expect(() => Object.create(C.prototype).pgUnmount()).not.toThrow();
  });

  it("writes the place into the address after a board's own pgGo move (A7a, review: Settings' panes, the Tools tabs, the project page)", () => {
    const order: string[] = [];
    class Board {
      pgGo(place: string) {
        order.push("design " + place);
      }
    }
    const C = withInstance(Board as unknown as LogicClass, { onAddress: () => order.push("address") }) as unknown as { prototype: { pgGo: (p: string) => void } };
    Object.create(C.prototype).pgGo("roles");
    expect(order).toEqual(["design roles", "address"]);
  });

  it("does nothing for pgGo on a board without one, and no longer wraps Settings' strip or ring (they are the Settings class's own)", () => {
    class Plain {}
    const C = withInstance(Plain as unknown as LogicClass) as unknown as { prototype: Record<string, unknown> };
    expect(() => (Object.create(C.prototype) as { pgGo: (p: string) => void }).pgGo("x")).not.toThrow();
    for (const name of ["pgNavShow", "pgRingGo"]) expect(C.prototype[name], name).toBeUndefined();
  });
});
