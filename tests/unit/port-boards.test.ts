// Every ported board runs: its legacy logic builds the bag from the sample registry and the generated screen
// renders it (A1b; SPEC 5). Server rendering only, so this proves the converter's output and the logic
// modules fit together; the browser behaviour is the draft build's smoke test.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
// @ts-expect-error the port tool is plain JavaScript
import { REWRITTEN } from "../../tools/port/port.mjs";
import { rewrittenLogic } from "./rewritten-logic";
import { DcHost, boardProps, type LogicClass, type Screen, type BoardMeta } from "../../app/ui/dc";

const screens = import.meta.glob<{ default: Screen; meta: BoardMeta }>("../../app/ui/generated/*.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/*.logic.ts");
const names = Object.keys(screens)
  .map((p) => p.replace(/^.*\/(.+)\.tsx$/, "$1"))
  .sort();

describe("ported boards", () => {
  it("has all 29 boards with a logic module each", () => {
    expect(names).toHaveLength(29);
    // A board whose logic was rewritten (tools/port REWRITTEN) has none here: the sample build mounts its module.
    for (const n of names.filter((x) => !Object.hasOwn(REWRITTEN, x))) expect(logics[`../../app/ui/legacy/${n}.logic.ts`], n).toBeTypeOf("function");
  });

  for (const name of names) {
    it(`${name} builds its bag and renders`, { timeout: 60_000 }, async () => {
      const s = await screens[`../../app/ui/generated/${name}.tsx`]!();
      const l = Object.hasOwn(REWRITTEN, name) ? { default: await rewrittenLogic(name, logics) } : await logics[`../../app/ui/legacy/${name}.logic.ts`]!();
      expect(s.meta.file).toBe(name);
      const props = boardProps(s.meta);
      // React's development warnings (an unknown DOM prop, a bad style key) fail the test.
      const warn = vi.spyOn(console, "error").mockImplementation(() => {});
      const host = new DcHost({ file: name, Logic: l.default, screen: s.default, props });
      const { bag, error } = host.bag();
      expect(error, `${name} renderVals`).toBeNull();
      expect(Object.keys(bag).length).toBeGreaterThan(Object.hasOwn(REWRITTEN, name) ? 30 : 50);
      // React 19's server renderer puts image preload hints first; the client render has none.
      const html = renderToStaticMarkup(createElement(DcHost, { file: name, Logic: l.default, screen: s.default, props })).replace(/^(?:<link rel="preload"[^>]*>)+/, "");
      const start = `<div class="sc-host" data-sc-name="${name}">`;
      expect(html.slice(0, start.length)).toBe(start);
      expect(html).toContain('id="sv-main"');
      expect(html).not.toContain("{{");
      expect(html).not.toContain("data-dc-tpl");
      expect(html.length).toBeGreaterThan(20_000);
      expect(warn.mock.calls.map((c) => String(c[0]).slice(0, 200))).toEqual([]);
      warn.mockRestore();
    });
  }
});
