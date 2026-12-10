// The draft host (SPEC 6): the index lists every pinned board, the board props take only the overrides a board
// declares (plus language), the draft output stays out of git and the image, and the app build never reads draft/.
// And the artifact host the draft is published to (2026-11-29, draft/artifact-host.ts): only the types it serves,
// no top-level name that starts with "_" (the shell template's page is Shell.dc.html), and its size limits.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// @ts-expect-error the port tool is plain JavaScript
import { REWRITTEN } from "../../tools/port/port.mjs";
import { boardProps, designHref } from "../../app/ui/dc";
import { HOST_SERVED_EXTENSIONS, hostLimit, hostProblems, pageFile, textCopyName } from "../../draft/artifact-host";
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
      // a board whose logic was rewritten (tools/port REWRITTEN) has its module elsewhere and no legacy file
      if (!Object.hasOwn(REWRITTEN, b.file)) expect(readdirSync(path.join(ROOT, "app/ui/legacy"))).toContain(b.file + ".logic.ts");
      else expect(readdirSync(path.join(ROOT, "app/ui/legacy"))).not.toContain(b.file + ".logic.ts");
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

describe("the artifact host's contract (2026-11-29)", () => {
  // A build as the draft writes it: pages, the notices, the credits page, assets (one top-level "_" name inside
  // assets/ is fine) and the map copies.
  const built = [
    { path: "index.html", bytes: 3_000 },
    { path: "Maps.dc.html", bytes: 700 },
    { path: "Shell.dc.html", bytes: 700 },
    { path: "map-credits.html", bytes: 2_000 },
    { path: "THIRD_PARTY_NOTICES.txt", bytes: 95_000 },
    { path: "assets/_Shell-sxcEL0Y9.js", bytes: 40_000 },
    { path: "assets/maplibre-gl-worker.mjs", bytes: 900_000 },
    { path: "assets/main-B99drunZ.css", bytes: 300_000 },
    { path: "assets/ibm-plex-sans-latin-400-normal.woff2", bytes: 20_000 },
    { path: "assets/logo.png", bytes: 9_000 },
    { path: "map/manifest.json", bytes: 9_000 },
    { path: "map/street.b64.txt", bytes: 10_868_388 },
    { path: "map/aerial.b64.txt", bytes: 10_262_232 },
    { path: "map/buildings.b64.txt", bytes: 963_352 },
  ];

  it("serves every type the draft build writes", () => {
    expect(hostProblems(built)).toEqual([]);
  });

  it("refuses a .pack or .bin file, or any type it does not list, whatever its size", () => {
    for (const p of ["map/street.pack", "map/aerial.pack", "map/buildings.bin", "map/x.wasm.gz", "LICENSE"]) {
      const out = hostProblems([...built, { path: p, bytes: 10 }]);
      expect(out, p).toHaveLength(1);
      expect(out[0], p).toMatch(new RegExp(`^${p.replace(/[.]/g, "\\.")}: the artifact host does not serve `));
    }
    for (const ext of [".pack", ".bin", ".gz", ".zip", ".dc"]) expect(HOST_SERVED_EXTENSIONS).not.toContain(ext);
    expect(hostProblems([{ path: "MAP/STREET.TXT", bytes: 1 }])).toEqual([]);
  });

  it("refuses a top-level name that starts with \"_\", file or folder, and only at the top", () => {
    expect(hostProblems([{ path: "_Shell.dc.html", bytes: 700 }])).toEqual(['_Shell.dc.html: the artifact host reserves top-level names that start with "_"']);
    expect(hostProblems([{ path: "_assets/a.js", bytes: 1 }])).toHaveLength(1);
    expect(hostProblems([{ path: "assets/_Shell-x.js", bytes: 1 }, { path: "map/_x.json", bytes: 1 }])).toEqual([]);
  });

  it("takes text files up to 16 MB and others up to 15 MB, and 255 files and 64 MB in all", () => {
    expect(hostLimit("map/aerial.b64.txt")).toBe(16_000_000);
    expect(hostLimit("assets/a.woff2")).toBe(15_000_000);
    for (const p of ["a.html", "a.css", "a.js", "a.mjs", "a.json", "a.txt", "a.md", "a.csv", "a.xml", "a.svg", "a.map", "a.geojson", "a.webmanifest"]) {
      expect(hostProblems([{ path: p, bytes: 16_000_000 }]), p).toEqual([]);
      expect(hostProblems([{ path: p, bytes: 16_000_001 }]), p).toHaveLength(1);
    }
    for (const p of ["a.png", "a.woff2", "a.wasm", "a.mp4", "a.pdf"]) {
      expect(hostProblems([{ path: p, bytes: 15_000_000 }]), p).toEqual([]);
      expect(hostProblems([{ path: p, bytes: 15_000_001 }])[0], p).toMatch(/over the artifact host's 15 MB limit for a binary file$/);
    }
    const many = Array.from({ length: 255 }, (_, i) => ({ path: `assets/f${i}.js`, bytes: 1 }));
    expect(hostProblems(many)).toEqual([]);
    expect(hostProblems([...many, { path: "assets/one-more.js", bytes: 1 }])).toEqual(["256 files, over the artifact host's 255 per publish"]);
    const heavy = Array.from({ length: 5 }, (_, i) => ({ path: `map/p${i}.b64.txt`, bytes: 12_800_000 }));
    expect(hostProblems(heavy)).toEqual([]);
    expect(hostProblems([...heavy, { path: "index.html", bytes: 1 }])).toEqual(["64000001 bytes in all, over the artifact host's 64 MB per publish"]);
  });

  it("names the binary pack copies .b64.txt, a type the host serves", () => {
    expect(textCopyName("street.pack")).toBe("street.b64.txt");
    expect(textCopyName("buildings.bin")).toBe("buildings.b64.txt");
    expect(hostProblems([{ path: "map/" + textCopyName("aerial.pack"), bytes: 10_262_232 }])).toEqual([]);
  });

  it("writes the shell template's page as Shell.dc.html, and leaves every board id as it is", () => {
    expect(pageFile("_Shell")).toBe("Shell.dc.html");
    expect(pageFile("Maps")).toBe("Maps.dc.html");
    expect(pageFile("Artboard-brj7")).toBe("Artboard-brj7.dc.html");
    expect(pageFile("__Twice")).toBe("_Twice.dc.html"); // one underscore only
    const pages = BOARDS.map((b) => pageFile(b.file));
    expect(new Set(pages).size).toBe(BOARDS.length);
    expect(pages.filter((p) => p.startsWith("_"))).toEqual([]);
    for (const b of BOARDS) if (!b.file.startsWith("_")) expect(pageFile(b.file)).toBe(b.file + ".dc.html");
    // The board id, its dc-file meta (draft/pages.mjs writes the meta from the generated file's name) and the
    // generated code keep "_Shell".
    expect(BOARDS.map((b) => b.file)).toContain("_Shell");
    expect(readFileSync(path.join(ROOT, "app/ui/generated/_Shell.tsx"), "utf8")).toContain(`"file": "_Shell"`);
    expect(readFileSync(path.join(ROOT, "draft/pages.mjs"), "utf8")).toMatch(/<meta name="dc-file" content="\$\{esc\(file\)\}">/);
  });

  it("forms every draft page name with pageFile, and no draft source names _Shell.dc.html", () => {
    const src = (f: string) => readFileSync(path.join(ROOT, "draft", f), "utf8");
    expect(src("pages.mjs")).toContain("here + pageFile(file)");
    expect(src("vite.config.ts")).toMatch(/\.map\(\(f\) => pageFile\(f\.slice\(0, -4\)\)\)/);
    expect(src("index.ts")).toContain("href: `./${pageFile(b.file)}`");
    expect(src("check-static.mjs")).toContain(': pageFile(b)');
    expect(src("smoke.mjs")).toContain('const SHELL_PAGE = pageFile("_Shell")');
    for (const f of readdirSync(path.join(ROOT, "draft")).filter((n) => /\.(ts|mjs|html|css)$/.test(n) && !n.endsWith(".dc.html"))) {
      expect(src(f), f).not.toContain("_Shell.dc.html");
    }
  });

  it("has no design link to a page the draft writes under another name (the shell's own page record aside)", () => {
    const dirs = ["app/ui/generated", "app/ui/generated/_shell", "app/ui/legacy"].map((d) => path.join(ROOT, d));
    const odd: string[] = [];
    for (const d of dirs) {
      for (const f of readdirSync(d).filter((n) => /\.(tsx?|mjs)$/.test(n))) {
        for (const line of readFileSync(path.join(d, f), "utf8").split("\n")) {
          if (/^\s*(\/\/|\/\*) GENERATED by tools\/port/.test(line)) continue;
          if (f === "_Shell.logic.ts" && /^const PAGE = \{ file: '_Shell\.dc\.html'/.test(line)) continue;
          for (const m of line.matchAll(/([A-Za-z0-9_-]+)\.dc\.html/g)) if (pageFile(m[1]!) !== m[0]) odd.push(`${f}: ${m[0]}`);
        }
      }
    }
    expect(odd).toEqual([]);
  });

  it("links every design link made through hr() to a page the draft writes under that name", () => {
    // The bridge's $link (app/ui/dc.ts designHref) writes `<File>.dc.html`, not pageFile: every hr() target must be a
    // board whose page keeps its own name (no leading "_"), and each target must be a literal the test can read.
    const walkDir = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkDir(path.join(d, e.name)) : [path.join(d, e.name)]));
    const targets = new Set<string>();
    const unread: string[] = [];
    for (const f of walkDir(path.join(ROOT, "app/ui/generated")).filter((n) => /\.tsx?$/.test(n))) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\bhr\(([^)]*)/g)) {
        const t = /^\s*v\s*,\s*"([^"\\]*)"\s*(?:,|$)/.exec(m[1]!)?.[1];
        if (t === undefined) unread.push(`${path.relative(ROOT, f)}: hr(${m[1]})`);
        else targets.add(t);
      }
    }
    expect(unread).toEqual([]);
    expect(targets.size).toBeGreaterThan(0);
    for (const t of targets) {
      expect(designHref(t, ""), t).toBe(pageFile(t));
      expect(BOARDS.map((b) => b.file), t).toContain(t);
    }
    // A target that starts with "_" would be linked under a name the host refuses and the draft never writes.
    expect(designHref("_Shell", "")).not.toBe(pageFile("_Shell"));
  });
});
