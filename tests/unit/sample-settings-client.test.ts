// A50b (B3b): the sample build's Settings (app/sample/settings-client.ts), the live values builder on the design's fixture. It replaces
// the design's Settings logic (app/ui/legacy/Settings.logic.ts, gone) and carries the behaviours the sample build's own hooks gave it
// (A7a, tests/unit/sample-settings-strip.test.ts, retired): the pane strip and the #set- ring wait for the faces, the address is written once the
// board mounts, and neither pass runs after the board has unmounted. The address after a pane button is the frame's wrapper (office.tsx), for Tools and
// the project page too: tests/unit/sample-office-hooks.test.ts.
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error the port tool is plain JavaScript
import { REWRITTEN } from "../../tools/port/port.mjs";
import { settingsValues } from "../../app/pages/settings/values";
import { sampleSettings, type ShellModule } from "../../app/sample/settings-client";
import { DcHost, boardProps, type LogicClass } from "../../app/ui/dc";
import * as D from "../../app/sample/settings-design";
import * as registry from "../../fixtures/canvas/registry";

type Any = any;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The class on a bare base: only what the hooks need. */
function bare(onAddress?: () => void) {
  class Base {
    state: Any = { pgPane: "company", pgRing: "" };
    props: Any = {};
    setState(p: Any, cb?: () => void) {
      this.state = { ...this.state, ...p };
      cb?.();
    }
  }
  const pages: unknown[] = [];
  const C = sampleSettings({ ShellLogic: Base as unknown as LogicClass, setPage: (p) => pages.push(p) } as ShellModule, { onAddress }) as Any;
  return { C, pages, make: () => Object.create(C.prototype) as Any };
}

describe("the board's logic is the sample's own (tools/port REWRITTEN)", () => {
  it("lists Settings as rewritten in A50b, with no legacy module left", () => {
    expect(REWRITTEN.Settings).toBe("A50b");
    expect(existsSync("app/ui/legacy/Settings.logic.ts")).toBe(false);
  });

  it("sets the page constant the shell reads, and carries it on the class", () => {
    const { C, pages } = bare();
    expect(pages).toEqual([C.page]);
    expect(C.page.file).toBe("Settings.dc.html");
  });
});

describe("the hooks the sample frame's wrappers used to carry for Settings (A7a)", () => {
  it("runs the pane strip's measure only after the faces have loaded", async () => {
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    let layouts = 0;
    const query = vi.fn(() => null);
    vi.stubGlobal("document", { fonts: { ready }, body: { get offsetWidth() { return ++layouts; } }, querySelector: query });
    const self = bare().make();
    self.pgNavShow();
    expect(layouts, "the page is laid out first, so every face it uses is asked for").toBe(1);
    await Promise.resolve();
    expect(query, "nothing measured while a face is loading").not.toHaveBeenCalled();
    loaded();
    await ready;
    await Promise.resolve();
    expect(query).toHaveBeenCalledWith('.pg-nav [aria-current="page"]');
  });

  it("scrolls a #set- row to the middle and focuses it, then only focuses it again, after the faces have loaded", async () => {
    vi.useFakeTimers();
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    const button = { focus: vi.fn() };
    const row = { scrollIntoView: vi.fn(), querySelector: () => button };
    const query = vi.fn(() => row);
    vi.stubGlobal("document", { fonts: { ready }, body: { offsetWidth: 0 }, activeElement: { id: "pg-h1" }, querySelector: query });
    const self = bare().make();
    self.state = { pgRing: "PRC1" };
    self.pgRingGo();
    await vi.advanceTimersByTimeAsync(400);
    expect(query, "no pass while a face is loading").not.toHaveBeenCalled();
    loaded();
    await ready;
    await vi.advanceTimersByTimeAsync(70);
    expect(query).toHaveBeenCalledWith('[data-set="PRC1"]');
    expect(row.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(button.focus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(row.scrollIntoView, "the second pass only focuses").toHaveBeenCalledTimes(1);
    expect(button.focus).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000);
    expect(self.state.pgRing, "the ring ends after two seconds").toBe("");
  });

  it("moves to a pane by writing it into the hash, and does nothing for the open pane (the frame's wrapper writes the address, office.tsx)", () => {
    const replace = vi.fn();
    vi.stubGlobal("window", { history: { replaceState: replace }, location: { hash: "" } });
    const address = vi.fn();
    const self = bare(address).make();
    self.pgGo("roles");
    expect(self.state.pgPane).toBe("roles");
    expect(replace).toHaveBeenCalledWith(null, "", "#roles");
    self.pgGo("roles");
    expect(replace, "a button for the open pane moves nothing").toHaveBeenCalledTimes(1);
    expect(address, "the address is the frame's wrapper's to write after the move").not.toHaveBeenCalled();
  });

  it("writes the address once the board mounts (a hand-typed pane), and runs neither pass after it unmounts, until it mounts again", async () => {
    vi.useFakeTimers();
    let loaded!: () => void;
    const ready = new Promise<void>((r) => (loaded = r));
    const query = vi.fn(() => null);
    vi.stubGlobal("document", { fonts: { ready }, body: { offsetWidth: 0 }, querySelector: query, activeElement: null });
    const address = vi.fn();
    const self = bare(address).make();
    self.state = { pgRing: "PRC1" };
    self.pgMount();
    expect(address).toHaveBeenCalledTimes(1);
    self.pgNavShow();
    self.pgRingGo();
    self.pgUnmount();
    loaded();
    await ready;
    await vi.advanceTimersByTimeAsync(500);
    expect(query, "the passes that were waiting for the faces do not run after the unmount").not.toHaveBeenCalled();
    self.pgMount();
    self.pgNavShow();
    await Promise.resolve();
    await Promise.resolve();
    expect(query).toHaveBeenCalledWith('.pg-nav [aria-current="page"]');
  });
});

describe("the values the board draws: the live builder's, with the design's state laid over", () => {
  async function host(viewAs: string, patch: Any = {}, props: Any = {}, facts: Record<string, unknown> = {}) {
    vi.resetModules();
    // The story facts live in the browser's storage: a memory one for the test, written through the registry sample-settings-client.ts holds
    // (the static import, not a reloaded one). unstubAllGlobals after each test drops it.
    if (Object.keys(facts).length) {
      const mem = new Map<string, string>();
      vi.stubGlobal("window", { localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } });
      for (const [k, v] of Object.entries(facts)) (registry as Any).story(k, v);
    }
    const shell = (await import("../../app/ui/legacy/_shell.logic")) as unknown as ShellModule;
    const screen = (await import("../../app/ui/generated/Settings")) as Any;
    const L = sampleSettings(shell);
    const h = new DcHost({ file: "Settings", Logic: L, screen: screen.default, props: boardProps(screen.meta, { viewAs, ...props }) });
    Object.assign(h.logic.state, patch);
    const { bag, error } = h.bag();
    expect(error, "renderVals").toBeNull();
    return { bag: bag as Any, logic: h.logic as Any };
  }

  it("the Owner's panes are the live page's, with the Website pane laid in where the design had it", async () => {
    const { bag } = await host("owner");
    expect((bag.pgNav as Any[]).map((n) => n.label)).toEqual([
      "Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments", "Data and backups", "Data sources",
      D.WEBSITE_LABEL, "Getting ready", "Lists", "Notifications", "Storm and map data", "Words", "Your profile",
    ]);
    expect(bag.pgIs.company).toBe(true);
    expect(bag.pgIs.website).toBe(false);
  });

  it("the Website pane is design-only state: the live builder never opens it, the fixture does", async () => {
    const live = settingsValues({ viewer: { seat: "owner", name: "x", roleName: "Owner" } as Any, pane: "website", data: {} as Any, actions: {} as Any, bag: {}, layout: { panes: [...D.PANE_IDS] } });
    expect(live.pgIs.website, "values.ts has no input for it").toBe(false);
    const { bag } = await host("owner", { pgPane: "website" });
    expect(bag.pgIs.website).toBe(true);
    expect(bag.pgIs.company).toBe(false);
    expect(bag.pgPaneName).toBe(D.WEBSITE_LABEL);
    expect((bag.pgNav as Any[]).filter((n) => n.cur === "page").map((n) => n.label)).toEqual([D.WEBSITE_LABEL]);
  });

  it("switches on every gated part the live page leaves off, and leaves the live defaults alone", async () => {
    const live = settingsValues({ viewer: { seat: "owner", name: "x", roleName: "Owner" } as Any, pane: "company", data: {} as Any, actions: {} as Any, bag: {} });
    const { bag } = await host("owner");
    for (const g of D.GATES) {
      expect(live[g], `${g} is false in values.ts`).toBe(false);
      expect(bag[g], `${g} is on in the sample`).toBe(true);
    }
  });

  it("a person who is not the Owner gets Your access and Your profile, the access pane being the design's", async () => {
    for (const who of ["pm", "sales-gabe", "sales-eli", "gc"]) {
      const { bag } = await host(who);
      expect((bag.pgNav as Any[]).map((n) => n.label), who).toEqual(["Your access", "Your profile"]);
      expect(bag.pgIs.access, who).toBe(true);
      expect(Array.isArray(bag.pgAcc) && bag.pgAcc.length > 0, `${who} reads its access lines`).toBe(true);
      expect(bag.pgSub).toBe(D.SUB_MINE);
    }
  });

  it("the rate groups and their rows are the live builder's, patched row by row (the lists are not replaced)", async () => {
    const { bag } = await host("owner", { pgPane: "rates" });
    const names = (bag.pgGroups as Any[]).map((g) => g.name);
    expect(names).toEqual(D.GROUP_LIST.map((g) => g[0]));
    const prc1 = (bag.pgGroups as Any[]).flatMap((g) => g.rows).find((r) => r.key === "PRC1");
    expect(prc1.status, "a rate row that carries a default").toBe(D.PB_STATUS);
    expect(prc1.pb).toBe(true);
    const tarp = (bag.pgGroups as Any[]).flatMap((g) => g.rows).find((r) => r.key === "TARP");
    expect(tarp.code, "a row without an ID").toBe(D.NO_CODE);
    expect(tarp.unknown).toBe(true);
    expect(tarp.chip.label).toMatch(/^unknown · Emergency tarp standing price · Carson$/);
  });

  it("a Pricebook price over a rate row's default reads Custom with its value, and a proposal adds its line (custom.<ID>, proposed.<ID>)", async () => {
    const rowOf = (bag: Any, key: string) => (bag.pgGroups as Any[]).flatMap((g) => g.rows).find((r) => r.key === key);
    const rates = async (facts: Record<string, unknown>) => (await host("owner", { pgPane: "rates" }, {}, facts)).bag;
    const was = rowOf(await rates({}), "PRC1");
    expect(was.status).toBe(D.PB_STATUS);
    expect(was.setLine).toBe("");
    const custom = { value: 185, who: "Carson", when: "Nov 20" };
    const cu = rowOf(await rates({ "custom.PRC-1": custom }), "PRC1");
    expect(cu.status).toBe("Custom");
    expect(cu.value).toBe("$185.00 per square");
    expect(cu.setLine).toMatch(/^Custom · Carson · Nov 20 · default /);
    const proposal = { value: 190, who: "Allen", when: "Nov 21" };
    const line = "Proposed by Allen: $190.00 per square. Waiting for approval.";
    const both = rowOf(await rates({ "custom.PRC-1": custom, "proposed.PRC-1": proposal }), "PRC1");
    expect(both.status, "the custom price is still the one in use").toBe("Custom");
    expect(both.value).toBe("$185.00 per square");
    expect(both.setLine).toBe(line);
    // a proposal on a row with no custom price keeps the default's status and value
    const only = rowOf(await rates({ "proposed.PRC-1": proposal }), "PRC1");
    expect(only.status).toBe(D.PB_STATUS);
    expect(only.value).toBe(was.value);
    expect(only.setLine).toBe(line);
    // a row that carries no default takes neither
    const tarp = rowOf(await rates({ "custom.TARP": custom, "proposed.TARP": proposal }), "TARP");
    expect(tarp.status).not.toBe("Custom");
    expect(tarp.setLine).toBe("");
  });

  it("Company: the design's rows, with the live page's legal rows left out and the Logo row added", async () => {
    const { bag } = await host("owner");
    const keys = (bag.pgCo as Any[]).map((r) => r.k);
    expect(keys).toEqual(["Display name", "Legal name", "Legal address", "City contractor license number", "State excise license number", "Time zone", "Phone", "Email", "Support contact", "Booking contact", D.LOGO_ROW]);
    expect((bag.pgCo as Any[]).find((r) => r.k === "Time zone").v).toBe(D.TIME_ZONE);
  });

  it("a panel state is the design's own: loading and unavailable hide the list, first use leaves the warranty unset", async () => {
    const loading = await host("owner", { pgPane: "rates" }, { panelState: "loading" });
    expect(loading.bag.pgRLoading).toBe(true);
    expect(loading.bag.pgRReady).toBe(false);
    const down = await host("owner", { pgPane: "rates" }, { panelState: "unavailable" });
    expect(down.bag.pgRUnavailable).toBe(true);
    const first = await host("owner", { pgPane: "documents" }, { panelState: "first use" });
    expect(first.bag.pgWyUnset).toBe(true);
    const normal = await host("owner", { pgPane: "documents" });
    expect(normal.bag.pgWyUnset).toBe(false);
    expect(normal.bag.pgWyNow).toBe("5 years");
  });

  it("a setting's value is checked and shown as the design did", async () => {
    const { logic } = await host("owner");
    const s = { format: "dollars per square", id: "PRC-1" };
    expect(logic.pgCheck(s, "abc")).toBe("Enter a number in dollars per square, for example 12.");
    expect(logic.pgCheck(s, "385")).toBe("");
    expect(logic.pgShow(s, "385")).toBe("$385.00 per square");
    expect(logic.pgCheck({ format: "percent, under 100", id: "PRC-6" }, "100")).toBe("A margin of 100% or more is refused.");
    expect(logic.pgCheck({ format: "1 to 99", id: "x" }, "0")).toBe("Enter 1 to 99 years.");
    expect(logic.pgShow({ format: "business days" }, "1")).toBe("1 business day");
  });
});
