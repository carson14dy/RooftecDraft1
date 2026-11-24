import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";

// A1a of the app plan (docs/plan/rooftec-app-plan.md), part 1: the tests that do not need the pinned canvas.
// The tests over the pinned design files and sample-figures.json come with the canvas pin, the next step after I1.
//
// They hold what A1a promised: the ten golden files signed on 2026-11-17 keep every byte apart from their status
// line; the constants block and version stay as signed; the phrases Carson's answers replaced are gone from the rule
// files except the signed lines kept under a dated note; the old domain is left only in history; the recorded plan and
// the reference copies name no model, no advisor command and no working folder; and no price file is tracked.

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

function markdownFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) return markdownFiles(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

// The model names and the advisor's command name are held here by their SHA-256 only, so this file names none of
// them either. A word is a run of letters, lower-cased; the rule file's own name, CLAUDE.md, is not a model name.
const modelWordHashes = new Set([
  "09cf980b5ff304ac11b7f6d2c5c263da2a867425798ef5cc5d2ebcf55c4fcd23",
  "e12ce8285efc67c6d93d3a122e2589ed95089bcbb775ba5634d94e2b8385db07",
  "c9ad8f2cc1294afa0ef22fc2c019ff7243cdd272b2147ddca3f34c5036b05768",
  "5a5110ebe1544b31e6d4207a419bc1deb148735f89ae984ff0a2ab809b51f1df",
  "c857d09db23e6822e3600bc06ad8d58f92ed62bc8efd81c753f77048662cb97d",
  "053ea4804ef1bb33d4a3d6fb024a614b6d257cebc2bc7cd915da9c9522f37ffc",
  "60965168ce762e949600281ba6d01fee136e5b6e8257b1f216f9025ed324474c",
  "5d72436256ada53828b51895a94bb8489e9f1ac4fe937a8024ef1594e7045ff6",
  "57de4cf40144bdf7d00010f2f5557a7d642c2b9705309bfade167dd313e2ca93",
  "fc5a1047f5919892fcdf8aa79ea5d6bb6531b5c176939ef0110906cb225941c1",
  "920510199770f4d65cb8aaa2cd12bdb2b8c37f5b3907c50a734a0e3409da2823",
  "c70eca6b0f88f44d81a41311647e50fda1ac454ec04ffd442b0eb4743a993131",
  "7d3194f79e645c42e4396dda38be04766810ec6a00d00aced3ffc2a0a1f1a9ef",
]);
const commandHashes = new Set(["3ec7e6111cd62b68099dc623aea2cf3c69038529ce07617bfb3c143f2fe9e103"]);

function namesModel(line: string, words = modelWordHashes): boolean {
  return (line.replace(/claude\.md/gi, "").toLowerCase().match(/[a-z]+/g) ?? []).some((w) => words.has(sha256(w)));
}

function namesCommand(line: string, commands = commandHashes): boolean {
  return [...line.matchAll(/(?:^|[^\w/.-])\/([a-z][a-z-]*)/gi)].some(([, w]) => commands.has(sha256((w ?? "").toLowerCase())));
}

/** Every line of the files that matches one of the patterns, as "path: line". */
function hits(paths: string[], patterns: RegExp[]): { path: string; line: string }[] {
  return paths.flatMap((path) =>
    read(path)
      .split("\n")
      .filter((line) => patterns.some((p) => p.test(line)))
      .map((line) => ({ path, line })),
  );
}

describe("A1a: the ten golden files signed on 2026-11-17", () => {
  // Section 4 of the recorded sign-off names each file and the SHA-256 it was read at. The status line is the one
  // line the sign-off asks to change; the text it had when signed is kept here so the hash can be checked after it moves.
  // Section 7 asks for that line to say the file is signed; A1a part 2 changed it to the text in nowStatus.
  const signedStatus: Record<string, string> = {
    "fx06-warning-only.json": "proposed: awaiting Carson's sign-off",
    "hip-dormer.json": "proposed: awaiting Carson's sign-off",
    "two-mode.json": "proposed: awaiting Carson's sign-off",
    "stale-price.json": "proposed: awaiting Carson's sign-off",
    "fx06-finalized.json": "proposed: awaiting Carson's sign-off",
    "fx07-version-chain.json": "proposed: awaiting Carson's sign-off",
    "s31-holiday-clocks.json":
      "proposed, awaiting Carson's dated sign-off; counsel confirms the rules and the arithmetic",
    "fx15-communications.json": "proposed, awaiting Carson's dated sign-off",
    "fx09-installments.json": "proposed, awaiting Carson's dated sign-off",
    "t14-named-cases.json": "proposed, awaiting Carson's dated sign-off",
  };
  const signed = "signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged";
  const nowStatus = (file: string) =>
    file === "s31-holiday-clocks.json"
      ? `${signed}; counsel still confirms the rules and signs a pack before any clock is used with a customer`
      : signed;

  const signoff = read("docs/reference/fixture-signoff-2026-11-17.md");
  const recorded = [...signoff.matchAll(/^### 4\.\d+ `fixtures\/golden\/([^`]+)`[\s\S]*?File SHA-256 as read: `([0-9a-f]{64})`/gm)].map(
    ([, file, hash]) => ({ file: file ?? "", hash: hash ?? "" }),
  );

  it("the recorded sign-off names the same ten files, each with its SHA-256", () => {
    expect(recorded.map((r) => r.file).sort()).toEqual(Object.keys(signedStatus).sort());
  });

  it.each(recorded)("$file is byte-identical apart from its status line, at the signed SHA-256", ({ file, hash }) => {
    const lines = read(`fixtures/golden/${file}`).split("\n");
    const status = (lines[4] ?? "").match(/^ {2}"status": ("(?:[^"\\]|\\.)*"),$/);
    expect(status, "line 5 is the top-level status line").not.toBeNull();
    expect(namesModel(status![1] ?? ""), "the status line names no model").toBe(false);
    expect(JSON.parse(status![1] ?? ""), "the status line says the file is signed").toBe(nowStatus(file));
    lines[4] = `  "status": ${JSON.stringify(signedStatus[file])},`;
    expect(sha256(lines.join("\n"))).toBe(hash);
  });
});

describe("A1a: the constants page's machine-readable block and version", () => {
  // The SHA-256 of each block as signed at constants 0.5 and rules pack 0.1 (main at 4fd481d). A1a adds table lines
  // only. A later task that changes a block on purpose changes these hashes with its own dated line.
  const page = read("docs/spec/constants.md");
  const block = (heading: string) => page.split(heading)[1]?.match(/```json\n([\s\S]*?)\n```/)?.[1] ?? "";

  it("the machine-readable block is unchanged", () => {
    expect(sha256(block("## Machine-readable values"))).toBe(
      "37e6b4a2d3e8e36cf04f2a544ea29354890ff539363e194eeb77abed54ebfba0",
    );
    expect(JSON.parse(block("## Machine-readable values")).version).toBe("0.5");
  });

  it("the rules pack block is unchanged", () => {
    expect(sha256(block("\n## Rules pack"))).toBe("6337ee60e17678e4759a06babf139d838a29064a1b147e639e34c3aac4373362");
    expect(JSON.parse(block("\n## Rules pack")).version).toBe("0.1");
  });

  it("the page still states constants version 0.5", () => {
    expect(page).toMatch(/^\*\*Constants version 0\.5 /m);
  });
});

describe("A1a: the phrases Carson's answers replaced", () => {
  const scope = [
    "CLAUDE.md",
    ...markdownFiles("docs/spec"),
    "docs/plan/rooftec-plan-rev19.md",
    "docs/research/source-rights-ledger.md",
  ];
  const phrases = [
    /never requested/i,
    /never owner names/i,
    /owner enrichment/i,
    /allowlist/i,
    /no contractor or owner field/i,
    /an owner field fails/i,
    /crew-only/i,
    /\$0 rule/i,
  ];

  // The planning file of spec changes keeps these signed lines as they are, each under a dated note that says which
  // rule holds. Each entry is a piece of the line's own text, so a moved line still matches and a changed one does not.
  const kept: [string, string][] = [
    // The two LP2 rows, the data-model row that names PermitRecord, the FX14 line and the kickoff spec list (edit 42).
    ["docs/plan/rooftec-plan-rev19.md", "| LP2 | Permit-history panel per property: re-shingle permits"],
    ["docs/plan/rooftec-plan-rev19.md", "| LP2 | Permit-history panel per property, allowlisted fields"],
    ["docs/plan/rooftec-plan-rev19.md", "| Options, materials and permits (rev 19) |"],
    ["docs/plan/rooftec-plan-rev19.md", "- **FX14 Rights and provenance.**"],
    ["docs/plan/rooftec-plan-rev19.md", "permits-lead-source.md (section 6 rules and field allowlist)"],
    // The three lines that say offline is crew-only (edit 48).
    ["docs/plan/rooftec-plan-rev19.md", "- **Workflow.** A lead is a stage-1 Project"],
    ["docs/plan/rooftec-plan-rev19.md", "- Offline is crew-only and append-only."],
    ["docs/plan/rooftec-plan-rev19.md", "| Dec. 20 / G17 | Recorded: personal and company phones"],
    // The two dated notes, which quote the phrases (edits 42 and 48).
    ["docs/plan/rooftec-plan-rev19.md", "- **Dated note, 2026-11-17 and 2026-11-18 (Carson).** Carson answered City question 3"],
    ["docs/plan/rooftec-plan-rev19.md", "- **Dated note, 2026-11-17 (Carson).** Three offline uses"],
    // Still Carson's to confirm.
    ["docs/spec/photo-contract.md", "| Enter sections at the visit | Owner |"],
    ["docs/spec/photo-contract.md", "| 1 | Confirm that all three Owner on-site rows need a connection."],
    // Other sources, each still requested by named fields only.
    ["docs/research/source-rights-ledger.md", "| Minnehaha County Minnemap parcels |"],
    ["docs/research/source-rights-ledger.md", "| FEMA / ORNL USA Structures"],
  ];

  // Signed plan lines that still name the $0 rule. Edit 86 corrects the rule in CLAUDE.md only. These keep their
  // signed text, each under a dated note of 2026-11-22 that says the $0 rule became the $1,000 cap.
  const reported: [string, string][] = [
    ["docs/plan/rooftec-plan-rev19.md", "| 2 | CLAUDE.md | Implementer drafts in T1; Carson approves |"],
    ["docs/plan/rooftec-plan-rev19.md", "- **None of these changes the $0 rule.**"],
    ["docs/plan/rooftec-plan-rev19.md", "the never-commit list, the $0 rule, the G7 task-record fields and links to"],
    ["docs/plan/rooftec-plan-rev19.md", "Carson's recorded decision is **$0 additional spending until the app is finished.**"],
    ["docs/plan/rooftec-plan-rev19.md", "the version that best fits Carson's recorded decisions, the $0 rule and an efficient build"],
  ];

  // The dated note under each of the five reported lines (2026-11-22), which names the old rule to say what replaced it.
  const capNote = "- **Dated note, 2026-11-22 (Carson).** The $0 rule became the $1,000 cap";

  const found = hits(scope, phrases);
  const listed = [...kept, ...reported];

  it("finds the rule files", () => {
    expect(scope.length).toBeGreaterThan(10);
  });

  it("finds a phrase only on a kept or reported line", () => {
    const other = found
      .filter(({ path, line }) => !listed.some(([p, piece]) => p === path && line.includes(piece)))
      .filter(({ path, line }) => !(path === "docs/plan/rooftec-plan-rev19.md" && line.startsWith(capNote)))
      .map(({ path, line }) => `${path}: ${line.trim().slice(0, 140)}`);
    expect(other).toEqual([]);
  });

  it("finds the dated cap note once for each reported signed line", () => {
    expect(found.filter((h) => h.path === "docs/plan/rooftec-plan-rev19.md" && h.line.startsWith(capNote))).toHaveLength(
      reported.length,
    );
  });

  it.each(listed)("still finds the listed line once: %s %s", (path, piece) => {
    expect(found.filter((h) => h.path === path && h.line.includes(piece))).toHaveLength(1);
  });

  it("CLAUDE.md no longer says $0 rule and states the $1,000 cap in the Money guardrail", () => {
    const ruleFile = read("CLAUDE.md");
    expect(ruleFile).not.toMatch(/\$0 rule/i);
    expect(ruleFile.split("\n").find((l) => l.startsWith("- **Money.**"))).toContain("$1,000 cap");
  });

  it("would catch a line that states an old rule (the patterns are live)", () => {
    for (const sample of ["Owner names are never requested", "owner enrichment is excluded", "the field allowlist", "offline is crew-only", "None of them changes the $0 rule."]) {
      expect(phrases.some((p) => p.test(sample)), sample).toBe(true);
    }
  });
});

describe("A1a: the domain", () => {
  // History keeps the old address: the changelog, the decision register, the recorded app plan and two old task
  // records (planning file of spec changes, section 11). Two new lines of edits 65 and 66 say the old address is gone.
  const history = [
    "CHANGELOG.md",
    "docs/decisions/decision-register.md",
    "docs/plan/rooftec-app-plan.md",
    "docs/tasks/T13.md",
    "docs/tasks/audit-2026-11-08.md",
  ];
  const sayItIsGone: [string, string][] = [
    ["CURRENT_STATE.md", "Carson no longer owns therooftec.com (2026-11-18)."],
    ["docs/spec/photo-contract.md", "It replaced app.therooftec.com before any crew used the app"],
  ];
  const self = "tests/unit/a1a-records.test.ts";

  function grep(word: string): { path: string; line: string }[] {
    let out = "";
    try {
      out = git(["grep", "-n", "-I", "-i", "-e", word, "--", ".", ":!package-lock.json", `:!${self}`]);
    } catch (error) {
      if ((error as { status?: number }).status === 1) return []; // no match
      throw error;
    }
    return out
      .split("\n")
      .filter(Boolean)
      .map((row) => {
        const [path, , ...rest] = row.split(":");
        return { path: path ?? "", line: rest.join(":") };
      });
  }

  it('finds "therooftec" only in history and in the lines that say it is gone', () => {
    const other = grep("therooftec")
      .filter(({ path }) => !history.includes(path))
      .filter(({ path, line }) => !sayItIsGone.some(([p, piece]) => p === path && line.includes(piece)))
      .map(({ path, line }) => `${path}: ${line.trim().slice(0, 140)}`);
    expect(other).toEqual([]);
  });

  it.each([
    ["deploy/.env.example", 3],
    ["docs/spec/photo-contract.md", 1],
    ["server/buildings/import.ts", 1],
    ["server/storm/import.ts", 1],
  ] as const)('finds "app.rooftecstudio.com" in %s (%i lines)', (path, lines) => {
    expect(read(path).split("\n").filter((l) => l.includes("app.rooftecstudio.com"))).toHaveLength(lines);
  });

  it("the two public-data labels end with the new address", () => {
    expect(read("server/buildings/import.ts")).toContain('"Rooftec building index (app.rooftecstudio.com)"');
    expect(read("server/storm/import.ts")).toContain('"Rooftec storm import (app.rooftecstudio.com)"');
  });
});

describe("A1a: the recorded plan and the reference copies", () => {
  const copies = [
    "docs/plan/rooftec-app-plan.md",
    "docs/reference/fixture-signoff-2026-11-17.md",
    ...markdownFiles("docs/reference/legal"),
    "docs/research/labor-warranty.md",
  ];
  const lines = copies.flatMap((path) => read(path).split("\n").map((line) => ({ path, line })));
  const show = ({ path, line }: { path: string; line: string }) => `${path}: ${line.trim().slice(0, 140)}`;
  const workingPath = /\/tmp\/|\/home\/|scratchpad|\bpm\/app\b|(^|[\s`(])\.build\/|handbacks\//i;

  it("finds the recorded plan and every copy", () => {
    expect(copies).toContain("docs/reference/legal/research-law.md");
    expect(copies).toContain("docs/reference/legal/OUTLINE.md");
    expect(copies).toContain("docs/reference/legal/REVIEW.md");
    expect(copies.filter((p) => p.startsWith("docs/reference/legal/drafts/"))).toHaveLength(24);
  });

  it("has no model name", () => {
    expect(lines.filter((l) => namesModel(l.line)).map(show)).toEqual([]);
  });

  it("has no advisor command name", () => {
    expect(lines.filter((l) => namesCommand(l.line)).map(show)).toEqual([]);
  });

  it("has no working-folder path", () => {
    expect(lines.filter((l) => workingPath.test(l.line)).map(show)).toEqual([]);
  });

  it("would catch one (the checks are live)", () => {
    const test = new Set([sha256("zebra")]);
    expect(namesModel("signed by the Zebra advisor", test)).toBe(true);
    // The rule file's own name, built from the file name so this file does not spell the word.
    const ruleFileWord = "CLAUDE.md".replace(".md", "").toLowerCase();
    expect(namesModel("Read CLAUDE.md first", new Set([sha256(ruleFileWord)]))).toBe(false);
    expect(namesCommand("asked for /zebra and a second reader", test)).toBe(true);
    expect(namesCommand("see docs/zebra.md", test)).toBe(false);
    for (const sample of ["kept at /tmp/x", "in /home/x/repo", "the scratchpad copy", "in .build/tasks.json"]) {
      expect(workingPath.test(sample), sample).toBe(true);
    }
  });
});

describe("A1a: the three price files", () => {
  // The price map, the import file and the store price file never go into git (app plan 1.3, rule 4).
  const priceFiles = ["price-map.md", "pricebook-import.csv", "sioux-falls-2026-11-15.json"];

  it("none of them is tracked", () => {
    const tracked = git(["ls-files"]).split("\n").filter(Boolean);
    expect(tracked.length).toBeGreaterThan(100);
    expect(tracked.filter((path) => priceFiles.includes(basename(path)) || /(^|\/)prices\//.test(path))).toEqual([]);
  });
});
