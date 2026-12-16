import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// A15c, the git guardrail ("none of it goes into git or a fixture"): no tracked file holds a row from the City's real layers, every owner and
// contractor name in the synthetic layers is an invented one, and no shipped seed or migration inserts City data.

const ROOT = join(__dirname, "..", "..");
const tracked = (): string[] =>
  execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64_000_000 }).split("\0").filter(Boolean);

/** The files that may name a layer's fields: the synthetic layer, the mapping code, the tests that read them (A37: the close gate cleared by a
 *  City lookup's finaled date, on a synthetic SYN- permit; A32: the Document screen's FX14 case seeds synthetic owner, mailing and
 *  contractor values to prove they reach no General contractor or Crew answer; A36a: the Production proof's permit-lookup case names PERMITNUMBER on
 *  the recorded synthetic layers, SYN-B-L001 at "421 Synthetic Ave"; sample 2: a sample property skips the permit lookup, on synthetic SYN-B-S001
 *  and SYN-B-S002 at "410/420 Synthetic Ave"), the specs. */
const MAY_NAME_FIELDS = /^(tests\/integration\/(city-synthetic|a15c-city-(stores|roles|refresh)\.test|a15d-permit-lookup\.test|a37-closeout-engine\.test|a32-document-screen\.test|a36a-production\.test|a41-(drawer|layers)\.test|a42-walk-list\.test|sample-city-joins\.test)\.ts|tests\/integration\/a15-sweeps\.test\.ts|tests\/e2e\/a41-maps\.spec\.ts|tests\/integration\/a20b-search\.test\.ts|tests\/unit\/(city-domain|city-no-real-rows)\.test\.ts|server\/(city-(data|export|routes)|permit-lookup|map\/drawer)\.ts|db\/migrations\/(051_city_stores|182_store_regions|220_public_sources)\.sql|tests\/integration\/a60d-[a-z-]+\.test\.ts|docs\/|CLAUDE\.md|CHANGELOG\.md|CURRENT_STATE\.md|packages\/domain\/src\/(permit-tag|roof-age)\.ts)/;
// Case-insensitive: the permits layer writes its contractor field in lower case (contractor_name).
const FIELD = /\b(OWNNAME1|OWNNAME2|OWNADDRESS|OWNEROCCSTATUS|PERMITNUMBER)\b/;
const CONTRACTOR_FIELD = /\bcontractor_name\b/i;
const TEXT = /\.(ts|tsx|js|mjs|json|sql|csv|md|html|txt|yml|yaml|sh)$/;

describe("no real City row is in git", () => {
  const files = tracked().filter((f) => TEXT.test(f) && !f.startsWith("node_modules/") && !/^(tests\/visual\/goldens|\.sample-build|public\/fonts)/.test(f));

  it("no fixture, seed, script or source file outside the allowed few names a layer's field", () => {
    const hits = files.filter((f) => !MAY_NAME_FIELDS.test(f)).filter((f) => { const t = readFileSync(join(ROOT, f), "utf8"); return FIELD.test(t) || CONTRACTOR_FIELD.test(t); });
    expect(hits).toEqual([]);
  });

  it("no fixture or seed file holds a permit number or a parcel id of the real layers: every one in a file is SYN-", () => {
    const bad: string[] = [];
    for (const f of files.filter((x) => /^(fixtures|db\/seed|tests\/fixtures)/.test(x) || /seed/i.test(x))) {
      const text = readFileSync(join(ROOT, f), "utf8");
      for (const m of text.matchAll(/\b(BLD|PRM|RES|COM|SFB)[-_ ]?\d{4,}[-\d]*/g)) bad.push(`${f}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });

  it("the synthetic layers use only invented keys, names and streets", () => {
    const src = readFileSync(join(ROOT, "tests/integration/city-synthetic.ts"), "utf8");
    expect([...src.matchAll(/PERMITNUMBER: ([^,]+),/g)].map((m) => m[1]).every((v) => /permitNumber\(/.test(v!))).toBe(true);
    expect(src).toMatch(/`SYN-B-/);
    expect(src).toMatch(/`SYN-P/);
    const named = [...src.matchAll(/(OWNNAME[12]|CONTRACTOR_NAME): [`"]([^`"]+)[`"]/gi)];
    // The loop sees the contractor line and the owner lines (it would find nothing if the names were matched in the wrong case).
    expect(named.map((m) => m[1]!.toLowerCase())).toEqual(expect.arrayContaining(["contractor_name", "ownname1", "ownname2"]));
    for (const m of named) expect(m[2], m[1]).toMatch(/SYNTHETIC/);
    for (const m of src.matchAll(/(?:ADDRESS|OWNADDRESS): `[^`]*?\}? ([A-Za-z ]+)`/g)) expect(m[1], m[0]).toMatch(/Synthetic|Example/);
    expect(src).toContain("synthetic.invalid");
    // The role tests name an owner only through the invented ones.
    for (const f of ["tests/integration/a15c-city-roles.test.ts", "tests/integration/a15c-city-stores.test.ts"]) {
      for (const m of readFileSync(join(ROOT, f), "utf8").matchAll(/OWNER (ONE|TWO)/g)) expect(readFileSync(join(ROOT, f), "utf8").slice(m.index! - 12, m.index!), f).toMatch(/SYNTHETIC /);
    }
  });

  it("no migration or shipped seed inserts a City row: the stores are filled only by a person's refresh", () => {
    for (const f of files.filter((x) => x.startsWith("db/migrations/"))) {
      const sql = readFileSync(join(ROOT, f), "utf8");
      expect(/insert\s+into\s+city_(permit|parcel)\b/i.test(sql.replace(/--.*$/gm, "").replace(/create (?:or replace )?function[\s\S]*?\$\$;/gi, "")), f).toBe(false);
    }
  });

  it("the development folder an export file is saved to is ignored", () => {
    expect(readFileSync(join(ROOT, ".gitignore"), "utf8")).toMatch(/^\/city-exports\/$/m);
  });
});
