import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { zipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { NEVER_TABLE } from "../../server/bundle-export";

import {
  areaOfKey,
  BundleRefusal,
  exportableTables,
  restoreBlob,
  wholeNumber,
  checkFiles,
  isSafeEntryPath,
  listNames,
  matchNaturalKeys,
  embedCompany,
  namesCompany,
  uuidKey,
  mergePeople,
  pickSourceOwner,
  placeholderEmail,
  readManifest,
  refuseFiles,
  refuseFormat,
  refuseNames,
  refuseOtherCompany,
  refuseSchema,
  remapDeep,
  summaryLines,
  unpackZip,
  type ImportSummary,
  type Person,
} from "../../server/bundle-import";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const scratch: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "rooftec-import-unit-"));
  scratch.push(d);
  return d;
};
afterAll(() => scratch.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("isSafeEntryPath", () => {
  it("takes plain relative paths", () => {
    for (const ok of ["bundle.json", "projects/P-90001/project.json", "projects/P-90001/photos/before_work/a.jpg", "csv/projects.csv"]) expect(isSafeEntryPath(ok), ok).toBe(true);
  });
  it("refuses absolute, parent, backslash, drive, empty-segment, dot and control-character paths", () => {
    for (const bad of ["", "/etc/passwd", "../x", "a/../../x", "a/./b", "a//b", "a\\b", "C:/x", "c:x", "a/b/", "x\0y", "a\nb", "..", "."]) expect(isSafeEntryPath(bad), JSON.stringify(bad)).toBe(false);
    expect(isSafeEntryPath("a".repeat(501))).toBe(false);
  });
});

describe("the refusal messages", () => {
  it("say what is wrong in plain words", () => {
    expect(refuseFormat("rooftec-bundle/2")).toBe("This file is not a Rooftec project bundle this version can read (format rooftec-bundle/2).");
    expect(refuseFormat(undefined)).toBe("This file is not a Rooftec project bundle this version can read (format none).");
    expect(refuseSchema("0369", "0370")).toBe("The bundle was made by a Rooftec at database version 0369; this one is at 0370. Update the older one (npm run db:migrate after pulling) and export again.");
    expect(refuseOtherCompany("project")).toMatch(/under another company.*Remove the other copy first\.$/);
    expect(refuseFiles(["a.jpg (missing)"])).toBe("The bundle's files do not match its bundle.json: a.jpg (missing).");
    expect(refuseNames("the table auth_user")).toContain("never takes from a bundle");
  });
  it("lists a few names and counts the rest", () => {
    expect(listNames(["a", "b"])).toBe("a, b");
    expect(listNames(Array.from({ length: 12 }, (_, i) => `f${i}`), 3)).toBe("f0, f1, f2 and 9 more");
  });
});

describe("remapDeep", () => {
  const map = new Map([["old-company", "new-company"], ["u1", "u2"]]);
  it("replaces exact strings at any depth, and nothing else", () => {
    const input = { company_id: "old-company", note: "old-company is not a word here", nested: { list: ["u1", { who: "u1", n: 1, none: null }], deep: { deeper: { x: "old-company" } } }, flag: true };
    expect(remapDeep(input, map)).toEqual({ company_id: "new-company", note: "old-company is not a word here", nested: { list: ["u2", { who: "u2", n: 1, none: null }], deep: { deeper: { x: "new-company" } } }, flag: true });
    expect(input.company_id).toBe("old-company");
  });
  it("leaves keys alone and passes plain values through", () => {
    expect(remapDeep({ "old-company": "x" }, map)).toEqual({ "old-company": "x" });
    expect(remapDeep(5, map)).toBe(5);
    expect(remapDeep(null, map)).toBeNull();
  });
});

describe("natural keys", () => {
  it("matches the target's rows by name or key, and only those", () => {
    const hit = matchNaturalKeys("area", [{ id: "a1", name: "Missoula, MT" }, { id: "a2", name: "Sioux Falls, SD" }], [{ id: "t1", key: "Missoula, MT" }]);
    expect([...hit]).toEqual([["a1", "t1"]]);
    expect([...matchNaturalKeys("stage_definition", [{ id: "s1", key: "quote" }, { id: "s2", key: "lead" }], [{ id: "x1", key: "lead" }, { id: "x2", key: "quote" }])]).toEqual([["s1", "x2"], ["s2", "x1"]]);
  });
  it("matches nothing for a table with no natural key", () => {
    expect(matchNaturalKeys("project", [{ id: "p1", name: "x" }], [{ id: "t", key: "x" }]).size).toBe(0);
  });
});

describe("people", () => {
  const owner: Person = { id: "u-owner", name: "O", role: "owner_admin", membershipIds: ["m-o"] };
  const admin: Person = { id: "u-admin", name: "A", role: "owner_admin", membershipIds: ["m-a"] };
  const crew: Person = { id: "u-crew", name: "C", role: "crew", membershipIds: ["m-c"] };
  it("merges one person across jobs", () => {
    expect(mergePeople([[{ ...crew, membershipIds: ["m-2"] }], [crew, owner]]).map((p) => [p.id, p.membershipIds])).toEqual([["u-crew", ["m-2", "m-c"]], ["u-owner", ["m-o"]]]);
  });
  it("picks the exporter by their own notes, else the only Owner, else the lowest id", () => {
    expect(pickSourceOwner([crew], new Set())).toBeNull();
    expect(pickSourceOwner([owner, crew], new Set())).toMatchObject({ rule: "only owner", person: { id: "u-owner" } });
    expect(pickSourceOwner([owner, admin, crew], new Set(["m-o"]))).toMatchObject({ rule: "own notes", person: { id: "u-owner" } });
    expect(pickSourceOwner([owner, admin], new Set(["m-a"]))).toMatchObject({ rule: "own notes", person: { id: "u-admin" } });
    expect(pickSourceOwner([owner, admin], new Set(["m-a", "m-o"]))).toMatchObject({ rule: "lowest id", person: { id: "u-admin" } });
    expect(pickSourceOwner([owner, admin], new Set())).toMatchObject({ rule: "lowest id", person: { id: "u-admin" } });
  });
  it("takes the exporter the bundle names over every guess, and never guesses when the named one is not in the bundle", () => {
    const named = { userId: "u-owner", membershipId: "m-o" };
    // Two Owners; the guesses would say the admin (lowest id, or their notes), the bundle says the owner.
    expect(pickSourceOwner([owner, admin], new Set(), named)).toMatchObject({ rule: "named by the bundle", person: { id: "u-owner" } });
    expect(pickSourceOwner([owner, admin], new Set(["m-a"]), named)).toMatchObject({ rule: "named by the bundle", person: { id: "u-owner" } });
    expect(pickSourceOwner([owner, admin], new Set(), null)).toMatchObject({ rule: "lowest id", person: { id: "u-admin" } });
    // The exporter touched no row of the bundle: nobody becomes the importer (a guess would pick another Owner).
    expect(pickSourceOwner([admin, crew], new Set(["m-a"]), named)).toBeNull();
  });
  it("refuses an exporter who is not an Owner/Admin of the bundle, or whose membership is not theirs", () => {
    expect(() => pickSourceOwner([owner, crew], new Set(), { userId: "u-crew", membershipId: "m-c" })).toThrow(/^The bundle names its exporter wrongly/);
    expect(() => pickSourceOwner([owner, crew], new Set(), { userId: "u-owner", membershipId: "m-c" })).toThrow(/^The bundle names its exporter wrongly/);
    expect(pickSourceOwner([owner, crew], new Set(), { userId: "u-owner", membershipId: "m-o" })).toMatchObject({ rule: "named by the bundle" });
  });
  it("gives a person with no sign-in a stable address that is not a mailbox", () => {
    expect(placeholderEmail("u-crew")).toBe(placeholderEmail("u-crew"));
    expect(placeholderEmail("u-crew")).toMatch(/^imported-[0-9a-f]{16}@rooftec\.invalid$/);
    expect(placeholderEmail("u-crew")).not.toBe(placeholderEmail("u-owner"));
  });
});

describe("blob keys", () => {
  it("finds the area in a stored key", () => {
    expect(areaOfKey("companies/11111111-1111-4111-8111-111111111111/areas/22222222-2222-4222-8222-222222222222/photos/ab/abcd")).toBe("22222222-2222-4222-8222-222222222222");
    expect(areaOfKey("companies/11111111-1111-4111-8111-111111111111/photos/ab/abcd")).toBeNull();
  });
});

describe("unpackZip and the manifest", () => {
  const make = (files: Record<string, Uint8Array | string>) => {
    const dir = tmp();
    const zip = join(dir, "in.zip");
    writeFileSync(zip, zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? new TextEncoder().encode(v) : v])), { level: 0 }));
    const out = join(dir, "out");
    mkdirSync(out);
    return { zip, out };
  };
  const manifestFor = (files: Record<string, string>, extra: Record<string, unknown> = {}) => ({
    format: "rooftec-bundle/1",
    schemaVersion: "0370",
    exportId: "e",
    files: Object.entries(files).map(([path, c]) => ({ path, bytes: Buffer.byteLength(c), sha256: sha(Buffer.from(c)) })),
    projects: [],
    ...extra,
  });

  it("writes each file under the folder, hashed as written", async () => {
    const { zip, out } = make({ "bundle.json": "{}", "projects/P-1/project.json": "[1,2]", "projects/P-1/photos/a.jpg": "abc" });
    const u = await unpackZip(zip, out);
    expect(u.problems).toEqual([]);
    expect([...u.entries.keys()].sort()).toEqual(["bundle.json", "projects/P-1/photos/a.jpg", "projects/P-1/project.json"]);
    expect(u.entries.get("projects/P-1/photos/a.jpg")).toEqual({ bytes: 3, sha256: sha(Buffer.from("abc")) });
    expect(readFileSync(join(out, "projects/P-1/photos/a.jpg"), "utf8")).toBe("abc");
  });

  it("never writes outside the folder, and names the unsafe entries", async () => {
    const { zip, out } = make({ "ok.txt": "1", "../escape-unit.txt": "x", "/abs-unit.txt": "x", "a\\b.txt": "x" });
    const u = await unpackZip(zip, out);
    expect([...u.entries.keys()]).toEqual(["ok.txt"]);
    expect(u.problems).toHaveLength(3);
    expect(u.problems.every((p) => /unsafe name/.test(p))).toBe(true);
    expect(existsSync(join(out, "..", "escape-unit.txt"))).toBe(false);
    expect(existsSync("/abs-unit.txt")).toBe(false);
  });

  it("stops at its byte limit and says the zip is cut short when it is", async () => {
    const { zip, out } = make({ "big.bin": Buffer.alloc(5000, 1) });
    await expect(unpackZip(zip, out, 1000)).rejects.toThrow(/more than 4 GB/);
    const { zip: z2, out: o2 } = make({ "x.bin": Buffer.alloc(5000, 2) });
    const bytes = readFileSync(z2);
    writeFileSync(z2, bytes.subarray(0, 2500));
    await expect(unpackZip(z2, o2)).rejects.toThrow(/cannot be read|cut short/);
  });

  it("reads bundle.json: no file, not JSON and another format are refused with the format named", async () => {
    const none = make({ "x.txt": "1" });
    expect(() => readManifest(none.out, { entries: new Map(), problems: [] })).toThrow(/format not a zip, or empty/);
    const u0 = await unpackZip(none.zip, none.out);
    expect(() => readManifest(none.out, u0)).toThrow(/format none/);
    const bad = make({ "bundle.json": "not json" });
    const ub = await unpackZip(bad.zip, bad.out);
    expect(() => readManifest(bad.out, ub)).toThrow(/bundle\.json is not JSON/);
    const other = make({ "bundle.json": JSON.stringify({ format: "rooftec-bundle/9" }) });
    const uo = await unpackZip(other.zip, other.out);
    expect(() => readManifest(other.out, uo)).toThrow("This file is not a Rooftec project bundle this version can read (format rooftec-bundle/9).");
  });

  it("reads exportedBy when it is whole, and refuses one that is malformed", async () => {
    const good = make({ "bundle.json": JSON.stringify(manifestFor({}, { exportedBy: { userId: "u", membershipId: "m" } })) });
    expect(readManifest(good.out, await unpackZip(good.zip, good.out)).exportedBy).toEqual({ userId: "u", membershipId: "m" });
    const older = make({ "bundle.json": JSON.stringify(manifestFor({})) });
    expect(readManifest(older.out, await unpackZip(older.zip, older.out)).exportedBy).toBeUndefined();
    for (const bad of [null, "u", { userId: "u" }, { userId: "", membershipId: "m" }, { userId: 1, membershipId: "m" }, []]) {
      const m = make({ "bundle.json": JSON.stringify(manifestFor({}, { exportedBy: bad })) });
      const u = await unpackZip(m.zip, m.out);
      expect(() => readManifest(m.out, u)).toThrow(/malformed exportedBy/);
    }
  });

  it("checks every listed file: changed, missing, extra and unsafe are each named", async () => {
    const files = { "a.txt": "aaa", "b.txt": "bbb" };
    const { zip, out } = make({ ...files, "bundle.json": JSON.stringify(manifestFor(files)) });
    const u = await unpackZip(zip, out);
    const m = readManifest(out, u);
    expect(checkFiles(m, u)).toEqual([]);
    expect(checkFiles({ ...m, files: [...m.files, { path: "gone.txt", bytes: 1, sha256: "0".repeat(64) }] }, u)).toEqual(["gone.txt (missing)"]);
    expect(checkFiles({ ...m, files: m.files.map((f) => (f.path === "a.txt" ? { ...f, sha256: "1".repeat(64) } : f)) }, u)[0]).toMatch(/^a\.txt \(changed/);
    expect(checkFiles({ ...m, files: m.files.filter((f) => f.path !== "b.txt") }, u)).toEqual(["b.txt (not in bundle.json)"]);
    expect(checkFiles({ ...m, files: [...m.files, { path: "../x", bytes: 1, sha256: "0".repeat(64) }] }, u)[0]).toMatch(/unsafe name in bundle\.json/);
    expect(checkFiles(m, { ...u, problems: ['"../z" (unsafe name)'] })).toEqual(['"../z" (unsafe name)']);
    expect(checkFiles({ ...m, projects: [{ jobNumber: "P-1", projectId: "x", path: "projects/P-1", sample: true }] }, u)[0]).toMatch(/a project without its project\.json/);
  });
});

describe("a company id inside a value", () => {
  const second = "0a1b2c3d-1111-4222-8333-444455556666";
  const set = new Set([uuidKey(second)]);
  it("is found whole, in other case, without hyphens, inside text, in an object or a list", () => {
    expect(namesCompany(second, set)).toBe(second);
    expect(namesCompany(second.toUpperCase(), set)).toBe(second.toUpperCase());
    expect(namesCompany(second.replace(/-/g, ""), set)).not.toBeNull();
    expect(namesCompany(`companies/${second}/photos/ab`, set)).toBe(second);
    expect(namesCompany({ a: [1, { b: { companyId: second } }] }, set)).toBe(second);
    expect(namesCompany(["x", { y: null }], set)).toBeNull();
    expect(namesCompany("11111111-1111-4111-8111-111111111111", set)).toBeNull();
    expect(namesCompany(null, set)).toBeNull();
    expect(namesCompany({ $file: second, sha256: "x", bytes: 1 }, set)).toBeNull();
  });
  it("is found in every form Postgres reads a uuid: a hyphen after any four digits, braces, and an object key", () => {
    const k = uuidKey(second);
    const groups = k.match(/.{4}/g)!;
    expect(namesCompany(groups.join("-"), set)).not.toBeNull();
    expect(namesCompany(`{${groups.slice(0, 4).join("-")}${groups.slice(4).join("")}}`, set)).not.toBeNull();
    expect(namesCompany(`x ${groups.slice(0, 2).join("")}-${groups.slice(2, 3).join("")}-${groups.slice(3).join("-").toUpperCase()} y`, set)).not.toBeNull();
    expect(namesCompany({ [groups.join("-")]: 1 }, set)).not.toBeNull();
    expect(namesCompany({ n: [{ [`{${second}}`]: null }] }, set)).not.toBeNull();
    expect(namesCompany(groups.slice(1).join("-"), set)).toBeNull();
  });
  it("embedCompany replaces the source company inside text and keys, in any written form, and only that", () => {
    const src = "0a1b2c3d-1111-4222-8333-444455556666";
    const tgt = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
    const out = embedCompany({ key: `companies/${src}/areas/x`, [`companies/${src.toUpperCase()}`]: ["0a1b-2c3d1111-4222-8333444455556666", "other 11111111-1111-4111-8111-111111111111"] }, src, tgt);
    expect(out).toEqual({ key: `companies/${tgt}/areas/x`, [`companies/${tgt}`]: [tgt, "other 11111111-1111-4111-8111-111111111111"] });
    expect(embedCompany("abc", "not-a-uuid", tgt)).toBe("abc");
  });
});

describe("summaryLines", () => {
  const base: ImportSummary = { alreadyLoaded: false, exportId: "e", projects: ["P-90001", "P-90002"], rows: { photo: 3, project: 2 }, rowTotal: 5, files: 3, binaryCells: 1, people: [], skippedAudit: 2, renumbered: ["project_step_entered.seq"], deadLinks: ["delivery_link: token_sha256 was left out"], unrestoredFiles: ["photo p1"], leftOut: ["a thing"], question: "is it right?" };
  it("prints one summary with the counts, the notes and the open question", () => {
    const text = summaryLines(base).join("\n");
    expect(text).toContain("Loaded 2 projects (P-90001, P-90002): 5 rows, 3 stored files, 1 binary cells.");
    expect(text).toContain("Rows by table: photo 3, project 2");
    expect(text).toContain("Renumbered, order kept");
    expect(text).toContain("Dead link: delivery_link");
    expect(text).toContain("File not in the bundle: photo p1");
    expect(text).toContain("Open question for Carson: is it right?");
  });
  it("says only that nothing changed when it was already loaded", () => {
    expect(summaryLines({ ...base, alreadyLoaded: true })).toEqual(["Already loaded: nothing changed."]);
  });
});

describe("exportableTables (what an export can write)", () => {
  const columns = new Map<string, string[]>([
    ["project", ["id", "company_id", "property_id"]],
    ["property", ["id", "company_id", "area_id"]],
    ["area", ["id", "company_id"]],
    ["photo", ["id", "project_id", "section_id"]],
    ["roof_section", ["id", "structure_id"]],
    ["structure", ["id", "property_id"]],
    ["contact_point", ["id", "contact_id"]],
    ["contact", ["id"]],
    ["role_permission", ["role", "permission"]],
    ["backup_run", ["id"]],
    ["company", ["id"]],
    ["auth_user", ["id"]],
    ["lookup", ["id"]],
    ["linked_to_lookup", ["id", "lookup_id"]],
  ]);
  const fks = [
    { t: "project", rt: "property" },
    { t: "property", rt: "area" },
    { t: "photo", rt: "roof_section" },
    { t: "photo", rt: "company" },
    { t: "area", rt: "company" },
    { t: "area", rt: "auth_user" },
    { t: "linked_to_lookup", rt: "lookup" },
  ];
  it("takes the project tables, the grandchildren, the child rules and the keys they point at, and nothing else", () => {
    const ok = exportableTables(columns, fks, NEVER_TABLE, ["roof_section"], [{ child: "contact_point" }]);
    expect([...ok].sort()).toEqual(["area", "contact_point", "photo", "project", "property", "roof_section", "structure"]);
  });
  it("follows keys more than one step, and never into a table the bundle does not carry", () => {
    const more = exportableTables(columns, [...fks, { t: "area", rt: "lookup" }, { t: "lookup", rt: "role_permission" }], NEVER_TABLE, [], []);
    expect(more.has("lookup")).toBe(true);
    expect(more.has("role_permission")).toBe(true); // reached by keys, so an export could hold it
    expect(more.has("company")).toBe(false);
    expect(more.has("auth_user")).toBe(false);
    expect(more.has("backup_run")).toBe(false);
  });
  it("leaves out a table nothing in the job points to", () => {
    const ok = exportableTables(columns, fks, NEVER_TABLE, [], []);
    for (const t of ["role_permission", "backup_run", "company", "auth_user", "linked_to_lookup", "lookup"]) expect(ok.has(t), t).toBe(false);
  });
});

describe("wholeNumber", () => {
  it("takes whole numbers, as text or number", () => {
    expect(wholeNumber("123", "x")).toBe(123n);
    expect(wholeNumber(5, "x")).toBe(5n);
  });
  it("refuses anything else in plain words, not a SyntaxError", () => {
    for (const bad of ["abc", "1.5", "", "12e3", null, {}, 1.5, "99999999999999999999"]) {
      expect(() => wholeNumber(bad, "audit_event.id"), JSON.stringify(bad)).toThrow(BundleRefusal);
    }
    expect(() => wholeNumber("abc", "audit_event.id")).toThrow(/audit_event\.id that is not a whole number/);
  });
});

describe("restoreBlob when the bytes are not in the bundle", () => {
  const project = { path: "projects/P-1", projectId: "p", sample: false, records: {}, people: [], audit: [], leftOut: [] };
  const run = (table: string, src: Record<string, unknown>, required: boolean) => {
    const row: Record<string, unknown> = { blob_key: src.blob_key };
    const summary = { unrestoredFiles: [] as string[], files: 0 };
    const call = restoreBlob(table, src, row, project, new Map([[project.path, new Map()]]), new Map(), { companyId: "c" } as never, {} as never, summary as never, new Map(), [], "/nowhere", required);
    return { call, row, summary };
  };
  const foreign = "companies/00000000-0000-4000-8000-000000000001/photos/ab/abcdef";
  it("refuses a row that needs a key, naming the row, and never keeps the bundle's key", async () => {
    const { call, row } = run("job_document", { id: "d1", blob_key: foreign, sha256: "a".repeat(64) }, true);
    await expect(call).rejects.toThrow(BundleRefusal);
    await expect(call).rejects.toThrow(/stored file of job_document d1 .*projects\/P-1.*Nothing was changed/);
    expect(row.blob_key).not.toBe(foreign);
  });
  it("sets a key that may be empty to null", async () => {
    const { call, row, summary } = run("photo", { id: "p1", blob_key: foreign, sha256: "a".repeat(64) }, false);
    await call;
    expect(row.blob_key).toBeNull();
    expect(summary.unrestoredFiles).toEqual(["photo p1"]);
  });
  it("refuses a required row whose hash is missing or not a hash", async () => {
    await expect(run("job_document", { id: "d2", blob_key: foreign }, true).call).rejects.toThrow(/stored file of job_document d2/);
    await expect(run("job_document", { id: "d3", blob_key: foreign, sha256: "zz" }, true).call).rejects.toThrow(BundleRefusal);
  });
});
