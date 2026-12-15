import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";

// A1a of the app plan (docs/plan/rooftec-app-plan.md), part 1: the tests that do not need the pinned canvas.
// The tests over the pinned design files and sample-figures.json are in tests/unit/a1a-pin.test.ts (the canvas pin of
// 2026-11-25, made without I1).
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

// The pinned design's Spanish words use a common verb phrase ("is called") whose second word is spelled like one of
// the model words. The phrase, built from pieces so that this file does not spell it, is taken out before the
// model check of the added lines; the word alone is still found.
const spanishCalled = ["se", "lla" + "ma"].join(" ");
const spanish = (line: string) => line.replace(new RegExp(`\\b${spanishCalled}\\b`, "gi"), "");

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
    // The sign-off read the files at constants 0.5. On 2026-12-08 the version moved to 0.6 (COM-3 and COM-4 added to the block, no value
    // changed) and each file's stamp moved with it; the stamp is the one other thing put back here before the hash is checked.
    expect(sha256(lines.join("\n").replace('"constantsVersion": "0.6"', '"constantsVersion": "0.5"'))).toBe(hash);
  });
});

describe("A1a: the constants page's machine-readable block and version", () => {
  // The SHA-256 of each block as signed at constants 0.5 and rules pack 0.1 (main at 4fd481d). A1a adds table lines
  // only. A later task that changes a block on purpose changes these hashes with its own dated line: the machine
  // block's hash changed on 2026-11-29 for A52b's one new line, PHO-5 (upload link life), see CHANGELOG.md; and on 2026-12-08 for COM-3 and COM-4 (the commission rates, no value changed) with the version 0.6; and on 2026-12-09 for A47's IDX-1 (the restore window, 90 days, Carson 2026-11-17), a row A47 adds from that answer, see the dated note in constants.md; and on 2026-12-10 for A50a's PHO-6 (the backup disk warning, 80 percent, plan G23; see the dated A50a note in constants.md); and on 2026-12-14 for owner 9's LCK-1 to LCK-5 (the sign-in lockout schedule, Carson 2026-12-14, provisional; see the dated owner 9 note in constants.md).
  const page = read("docs/spec/constants.md");
  const block = (heading: string) => page.split(heading)[1]?.match(/```json\n([\s\S]*?)\n```/)?.[1] ?? "";

  it("the machine-readable block is unchanged", () => {
    expect(sha256(block("## Machine-readable values"))).toBe(
      "9d26d06c872668703718a96010516466351b63a4e29b8b05c15d33ff53f553cd",
    );
    expect(JSON.parse(block("## Machine-readable values")).version).toBe("0.6");
  });

  it("the rules pack block is unchanged", () => {
    expect(sha256(block("\n## Rules pack"))).toBe("6337ee60e17678e4759a06babf139d838a29064a1b147e639e34c3aac4373362");
    expect(JSON.parse(block("\n## Rules pack")).version).toBe("0.1");
  });

  it("the page still states constants version 0.6", () => {
    expect(page).toMatch(/^\*\*Constants version 0\.6 /m);
  });
});

// The allowed hits of the searches below are the lists in the planning file of spec changes: section 9 (the replaced
// phrases and, since section 12, "$0 rule"), section 11 ("therooftec" and "oracle") and section 12 ("DeYoung Roofing"),
// as fixed on 2026-11-24 in A1a part 2. Each allowed hit is named by its file, a piece of its own text (so a moved line
// still matches and a changed one does not) and what keeps it: the dated note in the same file, or the planning file's
// section. Every other hit fails, and so does a listed hit that is no longer found exactly once.
type Allowed = {
  path: string;
  piece: string;
  keptBy: string;
  /** The start of the dated note that keeps the line, in the same file. */
  note?: string;
  /** The note comes after the line, at most this many lines below it. */
  within?: number;
  /** The line is the piece alone, so a longer line with the same words is not covered. */
  exact?: boolean;
};

const covers = (a: Allowed, path: string, line: string) =>
  a.path === path && (a.exact ? line.trim() === a.piece : line.includes(a.piece));

/** A history file keeps its text as a whole (planning file, section 11: "History keeps its text"). */
type History = { path: string; keptBy: string };

const self = "tests/unit/a1a-records.test.ts";

/** Every line of the tracked files that holds the word, any case, as "path: line"; this file is left out. */
function grepTracked(word: string, paths: string[] = ["."]): { path: string; line: string }[] {
  let out = "";
  try {
    out = git(["grep", "-n", "-I", "-i", "-F", "-e", word, "--", ...paths, ":!package-lock.json", `:!${self}`]);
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

/** The hits that no list allows, as "path: line". */
function unlisted(found: { path: string; line: string }[], allowed: Allowed[], history: History[] = []): string[] {
  return found
    .filter(({ path }) => !history.some((h) => h.path === path))
    .filter(({ path, line }) => !allowed.some((a) => covers(a, path, line)))
    .map(({ path, line }) => `${path}: ${line.trim().slice(0, 140)}`);
}

/** The checks every list gets: no unlisted hit, each listed hit found once, and its dated note where it names one. */
function checkList(name: string, found: () => { path: string; line: string }[], allowed: Allowed[], history: History[] = []) {
  it(`finds ${name} only where the planning file's list allows it`, () => {
    expect(unlisted(found(), allowed, history)).toEqual([]);
  });

  it.each(allowed)(`still finds the listed ${name} line once: $path, $piece ($keptBy)`, (a) => {
    expect(found().filter((h) => covers(a, h.path, h.line))).toHaveLength(1);
  });

  const noted = allowed.filter((a) => a.note);
  if (noted.length > 0) {
    it.each(noted)(`finds the dated note that keeps the ${name} line: $path, $piece`, ({ path, piece, note, within }) => {
      const lines = read(path).split("\n");
      const at = lines.findIndex((l) => l.includes(piece));
      expect(lines.filter((l) => l.includes(piece)), "the piece is on one line of the file").toHaveLength(1);
      expect(at, "the line is in the file").toBeGreaterThanOrEqual(0);
      const notes = lines.map((l, i) => (l.trimStart().startsWith(note ?? "") ? i : -1)).filter((i) => i >= 0);
      expect(notes.length, "the dated note is in the same file").toBeGreaterThan(0);
      if (within !== undefined) {
        const next = notes.find((i) => i > at);
        expect(next, "a dated note follows the line").toBeDefined();
        expect((next ?? Infinity) - at, "the note follows closely").toBeLessThanOrEqual(within);
      }
    });
  }
}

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

  const plan = "docs/plan/rooftec-plan-rev19.md";
  const edit42 = "- **Dated note, 2026-11-17 and 2026-11-18 (Carson).** Carson answered City question 3";
  const edit48 = "- **Dated note, 2026-11-17 (Carson).** Three offline uses";
  // The dated note under each signed line that still names the $0 rule (2026-11-22), which names the old rule to say
  // what replaced it. Edit 86 corrects the rule in CLAUDE.md only.
  const capNote = "- **Dated note, 2026-11-22 (Carson).** The $0 rule became the $1,000 cap";
  const s9 = "planning file, section 9";

  const allowed: Allowed[] = [
    // The two LP2 rows, the data-model row that names PermitRecord, the FX14 line and the kickoff spec list (edit 42).
    { path: plan, piece: "| LP2 | Permit-history panel per property: re-shingle permits", keptBy: "edit 42's dated note", note: edit42 },
    { path: plan, piece: "| LP2 | Permit-history panel per property, allowlisted fields", keptBy: "edit 42's dated note", note: edit42 },
    { path: plan, piece: "| Options, materials and permits (rev 19) |", keptBy: "edit 42's dated note", note: edit42 },
    { path: plan, piece: "- **FX14 Rights and provenance.**", keptBy: "edit 42's dated note", note: edit42 },
    { path: plan, piece: "permits-lead-source.md (section 6 rules and field allowlist)", keptBy: "edit 42's dated note", note: edit42 },
    // The three lines that say offline is crew-only (edit 48).
    { path: plan, piece: "- **Workflow.** A lead is a stage-1 Project", keptBy: "edit 48's dated note", note: edit48 },
    { path: plan, piece: "- Offline is crew-only and append-only.", keptBy: "edit 48's dated note", note: edit48, within: 1 },
    { path: plan, piece: "| Dec. 20 / G17 | Recorded: personal and company phones", keptBy: "edit 48's dated note", note: edit48 },
    // The two dated notes, which quote the phrases.
    { path: plan, piece: edit42, keptBy: "the dated note itself (edit 42)" },
    { path: plan, piece: edit48, keptBy: "the dated note itself (edit 48)" },
    // Still Carson's to confirm.
    { path: "docs/spec/photo-contract.md", piece: "| Enter sections at the visit | Owner |", keptBy: `${s9}: still Carson's to confirm` },
    { path: "docs/spec/photo-contract.md", piece: "| 1 | Confirm that all three Owner on-site rows need a connection.", keptBy: `${s9}: still Carson's to confirm` },
    // Other sources, each still requested by named fields only.
    { path: "docs/research/source-rights-ledger.md", piece: "| Minnehaha County Minnemap parcels |", keptBy: `${s9}: another source, named fields only` },
    { path: "docs/research/source-rights-ledger.md", piece: "| FEMA / ORNL USA Structures", keptBy: `${s9}: another source, named fields only` },
    // The five signed lines that still name the $0 rule, each under its own dated note of 2026-11-22.
    { path: plan, piece: "| 2 | CLAUDE.md | Implementer drafts in T1; Carson approves |", keptBy: "the cap note of 2026-11-22", note: capNote, within: 30 },
    { path: plan, piece: "- **None of these changes the $0 rule.**", keptBy: "the cap note of 2026-11-22", note: capNote, within: 30 },
    { path: plan, piece: "the never-commit list, the $0 rule, the G7 task-record fields and links to", keptBy: "the cap note of 2026-11-22", note: capNote, within: 30 },
    { path: plan, piece: "Carson's recorded decision is **$0 additional spending until the app is finished.**", keptBy: "the cap note of 2026-11-22", note: capNote, within: 30 },
    { path: plan, piece: "the version that best fits Carson's recorded decisions, the $0 rule and an efficient build", keptBy: "the cap note of 2026-11-22", note: capNote, within: 30 },
  ];

  const found = () => hits(scope, phrases);
  const isCapNote = (h: { path: string; line: string }) => h.path === plan && h.line.startsWith(capNote);

  it("finds the rule files", () => {
    expect(scope.length).toBeGreaterThan(10);
  });

  // The five cap notes are hits themselves; they are checked by count, once for each signed $0 rule line.
  checkList("replaced-phrase", () => found().filter((h) => !isCapNote(h)), allowed);

  it("finds the dated cap note once for each signed line that names the $0 rule", () => {
    expect(found().filter(isCapNote)).toHaveLength(allowed.filter((a) => a.note === capNote).length);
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

describe("A1a: the lists catch a new hit", () => {
  // A line that is not on a list fails, even in a file that has listed lines, and so does a listed piece that changed.
  const allowed: Allowed[] = [{ path: "a.md", piece: "kept line", keptBy: "a note" }];
  it("reports an unlisted hit and leaves a listed one and a history file alone", () => {
    const found = [
      { path: "a.md", line: "the kept line, as signed" },
      { path: "a.md", line: "a new line with the word" },
      { path: "b.md", line: "history keeps the word" },
    ];
    expect(unlisted(found, allowed, [{ path: "b.md", keptBy: "history" }])).toEqual(["a.md: a new line with the word"]);
  });
});

/** History keeps its text (A53's wording sweep): the changelog, old task records, research, the archive, the plans, the decision register and the recorded sign-off. */
const isHistory = (path: string) =>
  path === "CHANGELOG.md" || /^docs\/(tasks|research|archive|plan|decisions)\//.test(path) || path.startsWith("docs/reference/fixture-signoff");

describe("A1a: the domain", () => {
  // History keeps the old address (planning file of spec changes, section 11). A53 removed the two present-tense
  // lines that named it, so everything outside history is clean.
  const s11 = "planning file, section 11: history keeps its text";
  const history: History[] = [
    { path: "CHANGELOG.md", keptBy: s11 },
    { path: "docs/decisions/decision-register.md", keptBy: s11 },
    { path: "docs/plan/rooftec-app-plan.md", keptBy: s11 },
    { path: "docs/tasks/T13.md", keptBy: s11 },
    { path: "docs/tasks/audit-2026-11-08.md", keptBy: s11 },
  ];

  it('finds "therooftec" only in history files (A53)', () => {
    expect(grepTracked("therooftec").filter(({ path }) => !isHistory(path)).map(({ path, line }) => `${path}: ${line.trim().slice(0, 140)}`)).toEqual([]);
  });

  it.each(history)("the history file $path is tracked", ({ path }) => {
    expect(git(["ls-files", "--", path]).trim()).toBe(path);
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

describe("A1a: the hosting words", () => {
  // Section 11 searches the files its edits 58 to 83 change for "oracle". A52 deleted the Oracle folder and changed the
  // lines of part C (C1, C4, C5, C13); A53 removed the last words outside history, so the search covers the whole repository.
  const edited = [
    "server/buildings/import.ts",
    "server/storm/import.ts",
    "tests/unit/map-layers.test.ts",
    "deploy/docker-compose.yml",
    "deploy/.env.example",
    "docs/spec/b1-slice.md",
    "docs/spec/photo-contract.md",
    "CURRENT_STATE.md",
    "docs/reference/live-dependency-checklist.md",
    "CLAUDE.md",
    "docs/spec/backup-restore.md",
    "docs/plan/rooftec-plan-rev19.md",
  ];
  it("searches files that are all tracked", () => {
    expect(git(["ls-files", "--", ...edited]).split("\n").filter(Boolean).sort()).toEqual([...edited].sort());
  });

  it('finds "oracle" only in history files, in the whole repository (A53)', () => {
    expect(grepTracked("oracle").filter(({ path }) => !isHistory(path)).map(({ path, line }) => `${path}: ${line.trim().slice(0, 140)}`)).toEqual([]);
  });

  it("A52 changed the four pointers of part C (C1, C4, C5, C13) to the AWS runbook, and the Oracle folder is gone", () => {
    expect(git(["ls-files", "--", ["infra", "oracle"].join("/")]).trim()).toBe("");
    expect(read("CLAUDE.md")).toContain("infra/aws/          OpenTofu files, first-boot file and runbook for the AWS server");
    expect(read("CURRENT_STATE.md")).toContain("(infra/aws/README.md, step 7)");
    expect(read("CURRENT_STATE.md")).toContain("infra/aws/README.md step 10 (the link header masked");
    expect(read("docs/reference/live-dependency-checklist.md")).toContain("Run the host check in infra/aws/README.md step 10");
    expect(read("infra/aws/README.md")).toContain("## Step 10: Check that customer links stay out of the logs");
    expect(read("infra/aws/README.md")).toContain("## Step 7: Open a terminal on the server and write its secret file");
  });
});

describe("A1a: the old company name", () => {
  // Section 12: "DeYoung Roofing" is replaced by DeYoung Technologies LLC and DeYoung Contracting (2026-11-22). The
  // whole repository is searched; the hits that may stay are the planning file's list of 2026-11-24.
  const plan = "docs/plan/rooftec-plan-rev19.md";
  const companyNote = '- **Dated note, 2026-11-22 (Carson).** "DeYoung Roofing" is replaced by DeYoung Technologies LLC';
  const edit87 = "  - Dated note (Carson, 2026-11-22): \"DeYoung Technologies LLC is my company name for the software";
  const s12 = "planning file, section 12, list of 2026-11-24";
  const letter = "docs/correspondence/city-gis-rights-inquiry-DRAFT.md";
  const allowed: Allowed[] = [
    // History.
    { path: "CHANGELOG.md", piece: "PR 3's City GIS letter merged, with DeYoung Roofing as sender", keptBy: `${s12}: history` },
    { path: "docs/tasks/design-cream.md", piece: "the manifest's description still says \"DeYoung Roofing\"", keptBy: `${s12}: history` },
    // The signed plan: the Identity line under edit 87's note, six rows under five notes, and the six notes.
    { path: plan, piece: "- **Identity.** Rooftec; planned DeYoung Technologies LLC and DeYoung Roofing", keptBy: "edit 87's dated note", note: edit87.trimStart(), within: 1 },
    { path: plan, piece: "| 17 | Who runs the pilot jobs | DeYoung Roofing if licensed in time", keptBy: "the company note of 2026-11-22", note: companyNote, within: 30 },
    { path: plan, piece: "demand beyond DeYoung Roofing, or app-store standi", keptBy: "the company note of 2026-11-22", note: companyNote, within: 30 },
    { path: plan, piece: "| Named Cloudflare Tunnel on a company domain (recommended) |", keptBy: "the company note of 2026-11-22", note: companyNote, within: 30 },
    { path: plan, piece: "**Not in the table:** a company domain for the crew phones' HTTPS address", keptBy: "the company note of 2026-11-22", note: companyNote, within: 30 },
    { path: plan, piece: "| C11 | Lien dates: work\\_commenced\\_at and last\\_work\\_at per party (DeYoung Roofing", keptBy: "the company note of 2026-11-22", note: companyNote, within: 30 },
    { path: plan, piece: "| S39 | Conditional and unconditional lien-waiver templates from DeYoung Roofing", keptBy: "the company note of 2026-11-22", note: companyNote, within: 30 },
    { path: plan, piece: edit87, keptBy: "the dated note itself (edit 87)" },
    // The City letter draft, in Carson's name, waiting until the company sells to customers, and the line about it.
    { path: letter, piece: "DeYoung Roofing is a roofing business in Sioux Falls.", keptBy: `${s12}: the letter waits for Carson` },
    { path: letter, piece: "_Status: in Carson's Gmail drafts, not sent (2026-11-06).", keptBy: `${s12}: the letter waits for Carson` },
    { path: letter, piece: "DeYoung Roofing", exact: true, keptBy: `${s12}: the letter waits for Carson (its sign-off line)` },
    { path: "CURRENT_STATE.md", piece: "city-gis-rights-inquiry-DRAFT.md), with DeYoung Roofing as sender", keptBy: `${s12}: the line about the letter` },
    // The old static mock, replaced by the canvas; A1a changes no code.
    { path: "docs/design/mock/ui.js", piece: 'aria-label="Company: DeYoung Roofing"', keptBy: `${s12}: the old mock` },
    { path: "docs/design/mock/history.html", piece: "Entered by DeYoung Ro", keptBy: `${s12}: the old mock` },
    // A sample the leftover test must still catch.
    { path: "tests/unit/design-leftovers.test.ts", piece: '"DeYoung Roofing\'s job files"', keptBy: `${s12}: a sample its test bans` },
    // This task's record, which lists these hits.
    { path: "docs/tasks/A1a.md", piece: '**"DeYoung Roofing" is found only where the planning file\'s list allows it**', keptBy: `${s12}: this task's record` },
  ];
  const isCompanyNote = (h: { path: string; line: string }) => h.path === plan && h.line.startsWith(companyNote);
  const found = () => grepTracked("DeYoung Roofing");

  // The five company notes name the old company to say what replaced it; they are checked by count.
  checkList('"DeYoung Roofing"', () => found().filter((h) => !isCompanyNote(h)), allowed);

  it("finds five company notes of 2026-11-22 in the signed plan, one under each group of rows", () => {
    expect(found().filter(isCompanyNote)).toHaveLength(5);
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

// ---- A1a part 2: what the follow-up run finished ----------------------------------------------------------------
// The makers' names are held here by hash, as the model names are: a word is a run of letters, lower-cased, held by
// its SHA-256. The list was written without opening the price files: the two makers the warranty research names (Maker A
// and Maker C in the copies) and other well-known shingle and underlayment makers. A short name held by an unsalted hash
// can be read back, so the list leaves out every maker the store price files name; the search for those names, like
// every price-file search, runs outside the repository (app plan 1.3, rule 4).

const makerWordHashes = new Set(
  `
  060e4334039720a92b1efb304e969086a3611c300a22197adb7e10dba4b82867
  0963138ab05e5555962cd40480825d2321d90b417a8effd6a93bd78e231d0591
  2ef039a65bed1a966d7c2d83f3b7841c2f637fcc07372e1f5d302fe995e8d298
  4a108f00446b93b295f95d53f6c77b9b49f9783a43db8997cf6ca46b4ce35004
  71296066d8546277ccdb1f68994bf09147fbd991c2b56cace5cad6d5f8a99f08
  7a62c1187b4217e70a6661e2182c744a5d8cd555f5f5d5d66ff5fdcadeeda0d7
  81c893172233cf056426a03b72e8668ab5200a0442d8d23482253143074d412f
  92e72c139a1521330694842219383c5beb9cb43a89c531d18b05db37285b2726
  abe20ef5f9942f85cd239dadfe94738b155f8e27cad9e685ee2b46ce761dfe8e
  `
    .split(/\s+/)
    .filter(Boolean),
);

const wordsOf = (line: string) => line.toLowerCase().match(/[a-z]+/g) ?? [];
const namesWord = (line: string, hashes: Set<string>) => wordsOf(line).some((w) => hashes.has(sha256(w)));

/** A1a part 1 ended at this commit; everything after it is the follow-up run. Absent in a shallow clone. */
const partOneEnd = "819b075";
/** The A1a task branch, held by its SHA-256 because its name holds a model word. */
const taskBranchHash = "29326166eb07dabc838f50af029b46c174e18afd9ce3216647ecdd81217177c9";

/**
 * The lines added since part 1, or null where the check does not apply: it runs only on the A1a task branch in a
 * clone that holds the part 1 commit. It skips in CI's shallow clone (no part 1 commit, and a detached checkout) and
 * on any other branch, so a later task's lines are never held to it.
 */
function addedSincePartOne(): { path: string; line: string }[] | null {
  try {
    git(["cat-file", "-e", `${partOneEnd}^{commit}`]);
    if (sha256(git(["rev-parse", "--abbrev-ref", "HEAD"]).trim()) !== taskBranchHash) return null;
  } catch {
    return null;
  }
  const out = git(["diff", `${partOneEnd}..HEAD`, "-U0", "--no-color", "--diff-filter=AM"]);
  let path = "";
  const added: { path: string; line: string }[] = [];
  for (const line of out.split("\n")) {
    if (line.startsWith("+++ ")) path = line.slice(4).replace(/^b\//, "");
    else if (line.startsWith("+")) added.push({ path, line: line.slice(1) });
  }
  return added;
}

describe("A1a part 2: the lists and the records the follow-up run finished", () => {
  // Carson's decision of 2026-11-25 ("Pin now, build app", round 38) puts the canvas gaps of the pin on the list of
  // open items (app plan 4.1, dated note of 2026-11-25). A gap line names the pinned design file of its screen, the
  // region, the gap and the task that fixes it, one line per gap:
  //   - `<Board>.dc.html`, <region>: <what the pin lacks>. Fixed by <task ID>.
  // A line that does not name a pinned design file is another kind of open item (4.1) and is not held to this form.
  describe("the list of open items (docs/plan/open-items.md)", () => {
    const text = read("docs/plan/open-items.md");
    const boards = new Set(readdirSync(join(root, "design/canvas/v1")).filter((f) => f.endsWith(".dc.html")));
    const tasks = new Set([...read("docs/plan/rooftec-app-plan.md").matchAll(/^\*\*(A[0-9]+[a-z]?) · /gm)].map((m) => m[1]));
    const GAP = /^- `([A-Za-z0-9_-]+\.dc\.html)`, ([^:]+): (.+)\. Fixed by (A[0-9]+[a-z]?(?:(?:, | and )A[0-9]+[a-z]?)*)\.$/;
    const gapLines = text.split("\n").filter((l) => /\.dc\.html/.test(l));

    it("is empty or ends with a newline, and every line naming a design file is a list line", () => {
      if (text.length) expect(text.endsWith("\n")).toBe(true);
      expect(gapLines.filter((l) => !l.startsWith("- "))).toEqual([]);
    });

    it("gives each canvas gap one line: its pinned design file, its region, the gap and the task that fixes it", () => {
      const bad = gapLines.filter((l) => {
        const m = l.match(GAP);
        if (!m) return true;
        const fixers = (m[4] as string).split(/, | and /);
        return !boards.has(m[1] as string) || !(m[2] as string).trim() || fixers.some((id) => !tasks.has(id));
      });
      expect(bad).toEqual([]);
      expect(new Set(gapLines).size).toBe(gapLines.length);
    });

    it("reads the form it checks (the check is live)", () => {
      expect(tasks.has("A2")).toBe(true);
      expect(boards.has("Project-Materials.dc.html")).toBe(true);
      expect("- `Project-Materials.dc.html`, pick list footer: no first-use state. Fixed by A2.").toMatch(GAP);
      expect("- `Project-Materials.dc.html`: no region and no task.").not.toMatch(GAP);
      expect("- `Project-Materials.dc.html`, footer: no task named.").not.toMatch(GAP);
    });
  });

  describe("the decision register", () => {
    const register = read("docs/decisions/decision-register.md");
    const heads = [...register.matchAll(/^#### (Thirty-\w+ round), (\d{4}-\d{2}-\d{2}) \(Carson, this chat\)$/gm)];
    const round = (title: string) => {
      const at = register.indexOf(`#### ${title}, `);
      const rest = register.slice(at);
      const end = rest.slice(4).search(/^#{3,4} /m);
      return end < 0 ? rest : rest.slice(0, end + 4);
    };
    const quotes = (block: string) => block.split("\n").filter((l) => l.startsWith("> ")).map((l) => l.slice(2));

    it("lists round 35, 36, 37 and 38 in that order, before part B", () => {
      const titles = heads.map((m) => m[1]);
      expect(titles.slice(-4)).toEqual(["Thirty-fifth round", "Thirty-sixth round", "Thirty-seventh round", "Thirty-eighth round"]);
      const partB = register.indexOf("### B. ");
      expect(partB).toBeGreaterThan(register.indexOf("#### Thirty-eighth round"));
      expect(heads.slice(-3).map((m) => m[2])).toEqual(["2026-11-22", "2026-11-24", "2026-11-25"]);
    });

    it("says the register holds rounds 1 to 38", () => {
      expect(register).toMatch(/rounds 1 to 38/);
      expect(register).not.toMatch(/rounds 1 to 3[57]\b/);
    });

    it("quotes round 38 word for word, and reads it as the pin without I1, with the gaps on the open-items list", () => {
      const block = round("Thirty-eighth round");
      expect(quotes(block)).toEqual(["Pin now, build app"]);
      expect(block).toContain("The canvas sweep I1 is not run before the pin.");
      expect(block).toContain("`docs/plan/open-items.md`");
    });

    it("quotes round 36 word for word", () => {
      expect(quotes(round("Thirty-sixth round"))).toEqual(["I confirm all 3 are correct."]);
    });

    it("quotes round 37 word for word, three messages", () => {
      expect(quotes(round("Thirty-seventh round"))).toEqual([
        "Go ahead and push",
        "And go ahead and merge whatever you think needs to be merged",
        "Okay, keep going with everything.",
      ]);
    });

    it("reads round 37 as a push with no merge yet, pull request 33", () => {
      const block = round("Thirty-seventh round");
      expect(block).toContain("pull request (number 33)");
      expect(block).toContain("A1a merges when it is finished and CI is green.");
    });
  });

  describe("the makers", () => {
    const copies = [
      "docs/plan/rooftec-app-plan.md",
      "docs/reference/fixture-signoff-2026-11-17.md",
      ...markdownFiles("docs/reference/legal"),
      "docs/research/labor-warranty.md",
    ];
    const lines = copies.flatMap((path) => read(path).split("\n").map((line) => ({ path, line })));
    const show = ({ path, line }: { path: string; line: string }) => `${path}: ${line.trim().slice(0, 140)}`;
    const owensCorning = (path: string) => read(path).split("\n").filter((l) => /Owens Corning/.test(l)).length;

    it("names no maker but Owens Corning, which the signed plan and constants.md name", () => {
      const named = lines.filter((l) => namesWord(l.line, makerWordHashes));
      expect(named.map(show)).toEqual([]);
    });

    it("keeps Owens Corning and its warranty link where the research names it, and Maker A and Maker C for the rest", () => {
      expect(owensCorning("docs/research/labor-warranty.md")).toBe(8);
      expect(owensCorning("docs/reference/legal/research-law.md")).toBe(2);
      expect(read("docs/research/labor-warranty.md")).toContain("https://www.owenscorning.com/roofing/warranty");
      const labor = read("docs/research/labor-warranty.md");
      expect(labor).toMatch(/Maker A/);
      expect(labor).toMatch(/Maker C/);
      expect(lines.filter((l) => /Maker B/.test(l.line)).map(show)).toEqual([]);
    });

    it("the signed plan and constants.md name Owens Corning (so the name is allowed)", () => {
      expect(read("docs/plan/rooftec-plan-rev19.md")).toContain("Owens Corning");
      expect(read("docs/spec/constants.md")).toContain("Owens Corning");
    });
  });

  describe("every line the follow-up run added", () => {
    const added = addedSincePartOne();
    const show = ({ path, line }: { path: string; line: string }) => `${path}: ${line.trim().slice(0, 140)}`;
    // Built from pieces so that this line is not itself a hit of the check it defines.
    const folder = (...parts: string[]) => parts.join("/");
    const workingPath = new RegExp(
      [folder("", "tmp", ""), folder("", "home", ""), "scratch" + "pad", "\\b" + folder("pm", "app") + "\\b", "(^|[\\s`(])\\.build/", "hand" + "backs/"].join("|"),
      "i",
    );
    // Runs on the A1a task branch only, in a clone with the part 1 commit. Skips in CI's shallow clone and on any
    // other branch (see addedSincePartOne); the same checks over the copies above still run everywhere.
    const run = added === null ? it.skip : it;
    const lines = added ?? [];

    run("is found, and is not empty", () => {
      expect(lines.length).toBeGreaterThan(100);
      expect(new Set(lines.map((l) => l.path)).has("tests/unit/a1a-records.test.ts")).toBe(true);
    });
    // Searching the pinned design files' 260,000 added lines takes longer than the default timeout.
    run("names no model", { timeout: 120_000 }, () => {
      expect(lines.filter((l) => namesModel(spanish(l.line))).map(show)).toEqual([]);
    });
    run("names no advisor command", { timeout: 120_000 }, () => {
      expect(lines.filter((l) => namesCommand(l.line)).map(show)).toEqual([]);
    });
    run("holds no planning or working-folder path", { timeout: 120_000 }, () => {
      expect(lines.filter((l) => workingPath.test(l.line)).map(show)).toEqual([]);
    });
    run("names no maker outside the allowed set", { timeout: 120_000 }, () => {
      expect(lines.filter((l) => namesWord(l.line, makerWordHashes)).map(show)).toEqual([]);
    });
  });

  it("would catch a name (the check is live)", () => {
    const phrase = `Cómo ${spanishCalled} la empresa`;
    expect(namesModel(phrase)).toBe(true);
    expect(namesModel(spanish(phrase))).toBe(false);
    expect(namesModel(spanish(`the ${spanishCalled.split(" ")[1]} weights`))).toBe(true);
    const words = new Set([sha256("zebra")]);
    expect(namesWord("a Zebra roof", words)).toBe(true);
    expect(namesWord("a zebrafish", words)).toBe(false);
  });

  it("holds the makers' hashes with no duplicate and only hex", () => {
    expect([...makerWordHashes].every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(makerWordHashes.size).toBe(9);
    expect(taskBranchHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("A1a: the decision register's part E and CHANGELOG.md", () => {
  // Part E says every dated line in it is in CHANGELOG.md word for word; the one exception it names is the
  // "Holiday clocks" line, which CHANGELOG.md gives in other words.
  const register = read("docs/decisions/decision-register.md");
  const start = register.indexOf("\n### E. ");
  const tail = register.slice(start + 1);
  const end = tail.slice(4).search(/\n#{2,3} /);
  const partE = end < 0 ? tail : tail.slice(0, end + 4);
  const dated = partE
    .split("\n")
    .filter((l) => /^\s*- \d{4}-\d{2}-\d{2}/.test(l))
    .map((l) => l.replace(/^\s*- /, ""));
  const changelogLines = new Set(read("CHANGELOG.md").split("\n").map((l) => l.replace(/^\s*- /, "")));

  it("finds part E and its dated lines", () => {
    expect(start).toBeGreaterThan(0);
    expect(dated.length).toBeGreaterThan(70);
    expect(dated.some((l) => l.startsWith("2026-11-25. The canvas pin."))).toBe(true);
  });

  it("has every dated line in CHANGELOG.md word for word, apart from the Holiday clocks line it names", () => {
    const missing = dated.filter((l) => !changelogLines.has(l) && !/^2026-11-17\. The acceptance pack's "Holiday clocks" row/.test(l));
    expect(missing.map((l) => l.slice(0, 80))).toEqual([]);
  });
});
