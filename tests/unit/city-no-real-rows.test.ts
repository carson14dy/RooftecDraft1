import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// A15c, the git guardrail ("none of it goes into git or a fixture"): no tracked file holds a row from the City's real layers, every owner and
// contractor name in the synthetic layers is an invented one, and no shipped seed or migration inserts City data.

const ROOT = join(__dirname, "..", "..");
const tracked = (): string[] =>
  execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64_000_000 }).split("\0").filter(Boolean);

/** The files that may name a layer's fields: the synthetic layer, the mapping code, the tests that read them, the specs. */
const MAY_NAME_FIELDS = /^(tests\/integration\/(city-synthetic|a15c-city-(stores|roles))\.ts|tests\/integration\/a15-sweeps\.test\.ts|tests\/unit\/(city-domain|city-no-real-rows)\.test\.ts|server\/city-(data|export|routes)\.ts|db\/migrations\/051_city_stores\.sql|docs\/|CLAUDE\.md|CHANGELOG\.md|CURRENT_STATE\.md|packages\/domain\/src\/(permit-tag|roof-age)\.ts)/;
const FIELD = /\b(OWNNAME1|OWNNAME2|OWNADDRESS|OWNEROCCSTATUS|PERMITNUMBER|CONTRACTOR_NAME)\b/;
const TEXT = /\.(ts|tsx|js|mjs|json|sql|csv|md|html|txt|yml|yaml|sh)$/;

describe("no real City row is in git", () => {
  const files = tracked().filter((f) => TEXT.test(f) && !f.startsWith("node_modules/") && !/^(tests\/visual\/goldens|\.sample-build|public\/fonts)/.test(f));

  it("no fixture, seed, script or source file outside the allowed few names a layer's field", () => {
    const hits = files.filter((f) => !MAY_NAME_FIELDS.test(f)).filter((f) => FIELD.test(readFileSync(join(ROOT, f), "utf8")));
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
    for (const m of src.matchAll(/(OWNNAME[12]|CONTRACTOR_NAME): [`"]([^`"]+)[`"]/g)) expect(m[2], m[1]).toMatch(/SYNTHETIC/);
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
      expect(/insert\s+into\s+city_(permit|parcel)\b/i.test(sql.replace(/--.*$/gm, "").replace(/create function[\s\S]*?\$\$;/gi, "")), f).toBe(false);
    }
  });

  it("the development folder an export file is saved to is ignored", () => {
    expect(readFileSync(join(ROOT, ".gitignore"), "utf8")).toMatch(/^\/city-exports\/$/m);
  });
});
