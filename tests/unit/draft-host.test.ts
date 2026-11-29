// The draft host (SPEC 6): the index lists every pinned board, the board props take only the overrides a board
// declares (plus language), the draft output stays out of git and the image, and the app build never reads draft/.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { boardProps } from "../../app/ui/dc";
import { BOARDS, GROUPS } from "../../draft/boards";
import { readOverrides } from "../../draft/overrides";

const ROOT = path.resolve(__dirname, "../..");
const PIN = path.join(ROOT, "design/canvas/v1");

describe("draft index", () => {
  it("lists every pinned board once, with its preview width", () => {
    const pinned = readdirSync(PIN).filter((f) => f.endsWith(".dc.html")).map((f) => f.slice(0, -8)).sort();
    expect(BOARDS.map((b) => b.file).sort()).toEqual(pinned);
    expect(new Set(BOARDS.map((b) => b.file)).size).toBe(BOARDS.length);
    for (const b of BOARDS) {
      const src = readFileSync(path.join(PIN, b.file + ".dc.html"), "utf8");
      const w = /"\$preview":\{"width":(\d+)/.exec(src)?.[1];
      expect(Number(w), b.file).toBe(b.w);
    }
    expect(GROUPS.every((g) => g.boards.length > 0)).toBe(true);
  });

  it("has a generated screen and logic module for every board", () => {
    for (const b of BOARDS) {
      expect(readdirSync(path.join(ROOT, "app/ui/generated"))).toContain(b.file + ".tsx");
      expect(readdirSync(path.join(ROOT, "app/ui/legacy"))).toContain(b.file + ".logic.ts");
    }
  });
});

describe("board props", () => {
  const meta = {
    props: {
      viewAs: { editor: "enum", default: "owner" },
      connection: { editor: "enum", default: "online" },
      $preview: { width: 1440, height: 900 },
    },
  };
  it("starts from the defaults and skips $preview", () => {
    expect(boardProps(meta, {})).toEqual({ viewAs: "owner", connection: "online" });
  });
  it("applies only the overrides the board declares, and language everywhere", () => {
    expect(boardProps(meta, { connection: "offline", payPage: "pending", language: "Español" })).toEqual({
      viewAs: "owner",
      connection: "offline",
      language: "Español",
    });
  });
  it("reads no overrides when browser storage is missing", () => {
    expect(readOverrides()).toEqual({});
  });
});

describe("the draft stays out of git, the image and the app build", () => {
  it("ignores the draft output and the generated board pages", () => {
    const gi = readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n");
    expect(gi).toContain("/.draft-dist/");
    expect(gi).toContain("/draft/*.dc.html");
    expect(readFileSync(path.join(ROOT, ".dockerignore"), "utf8").split("\n")).toContain(".draft-dist");
  });
  it("ignores the packed map data in git and the image (map toolbar, R10)", () => {
    expect(readFileSync(path.join(ROOT, ".gitignore"), "utf8").split("\n")).toContain("/.draft-pack/");
    expect(readFileSync(path.join(ROOT, ".dockerignore"), "utf8").split("\n")).toContain(".draft-pack");
  });
  it("keeps the draft's sources flat, so the outside-host scan below reads every one", () => {
    const entries = readdirSync(path.join(ROOT, "draft"), { withFileTypes: true });
    expect(entries.filter((e) => e.isDirectory()).map((e) => e.name)).toEqual([]);
    expect(entries.filter((e) => /\.(tsx|jsx)$/.test(e.name)).map((e) => e.name)).toEqual([]);
  });
  it("imports no module that holds live map addresses into the draft (map toolbar, §11.7)", () => {
    for (const f of readdirSync(path.join(ROOT, "draft")).filter((n) => /\.(ts|mjs)$/.test(n))) {
      const s = readFileSync(path.join(ROOT, "draft", f), "utf8");
      for (const m of s.matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g)) {
        expect(m[1], `${f} imports ${m[1]}`).not.toMatch(/(?:^|\/)(?:rooftec-style|aerial|credits-live)(?:\.ts)?$|openfreemap-liberty\.json$|components\/MapView/);
      }
    }
  });
  it("registers no draft route", () => {
    expect(readFileSync(path.join(ROOT, "app/routes.ts"), "utf8")).not.toMatch(/__draft|draft\/|\.dc\.html|ui\/generated|ui\/legacy|\/dc"/);
  });
  it("names no outside host in the draft sources", () => {
    for (const f of readdirSync(path.join(ROOT, "draft")).filter((n) => /\.(ts|mjs|html|css)$/.test(n) && !n.endsWith(".dc.html"))) {
      const s = readFileSync(path.join(ROOT, "draft", f), "utf8");
      expect(s, f).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/);
    }
  });
});
