import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// T13 F-D (Carson-delegated, 2026-11-07): what a customer link can read is left to the public routes for the pilot. A
// link session runs as rooftec_app with company-wide row-level security (no link role and no restrictive policies), so
// these routes are what keep a link to its own delivery's documents. This test reads server/public-links.ts and holds
// its SQL to what the routes read today. A new route that reads another table (contact, membership, audit_event, ...)
// fails here, which forces the decision recorded for F-D: close the read half with restrictive per-link policies first.

const SRC = readFileSync(join(process.cwd(), "server", "public-links.ts"), "utf8");

/** The tables the public routes read today, and the only tables they write. */
const READS = ["agreement", "agreement_document", "agreement_signature", "closeout_document", "company", "estimate_document", "estimate_version", "evidence", "payment_document", "project", "property", "signed_link"];
const WRITES = ["agreement_signature", "evidence"];
/** SECURITY DEFINER functions: none is called from the public routes' SQL. */
const DEFINERS = ["app_request_context", "app_tenant_context", "auth_first_company_id", "company_member_names", "resolve_signed_link", "schema_version"];
/** The only helpers from other server modules: errors, the time formatter, the link context and the pool type. */
const IMPORTS = ["HttpError", "ISO_US", "LinkTenant", "RequestPool", "localTimes", "withLinkTenant"];

interface Query {
  literal: boolean;
  text: string;
  interpolations: string[];
}

/** Every `.query(` call's first argument as written: a string or template literal, or something else (not literal). */
function queries(src: string): Query[] {
  const out: Query[] = [];
  const space = (i: number) => {
    while (i < src.length && /\s/.test(src[i]!)) i += 1;
    return i;
  };
  for (const m of src.matchAll(/\.query\b/g)) {
    let i = space(m.index + m[0].length);
    if (src[i] === "<") {
      for (let depth = 0; i < src.length; i += 1) {
        if (src[i] === "<") depth += 1;
        else if (src[i] === ">" && --depth === 0) {
          i += 1;
          break;
        }
      }
    }
    i = space(i);
    if (src[i] !== "(") continue;
    i = space(i + 1);
    const quote = src[i]!;
    if (!["\"", "'", "`"].includes(quote)) {
      out.push({ literal: false, text: src.slice(i, i + 60), interpolations: [] });
      continue;
    }
    let text = "";
    const interpolations: string[] = [];
    let j = i + 1;
    while (j < src.length && src[j] !== quote) {
      if (src[j] === "\\") {
        text += src.slice(j, j + 2);
        j += 2;
      } else if (quote === "`" && src[j] === "$" && src[j + 1] === "{") {
        let k = j + 1;
        for (let depth = 0; k < src.length; k += 1) {
          if (src[k] === "{") depth += 1;
          else if (src[k] === "}" && --depth === 0) break;
        }
        interpolations.push(src.slice(j + 2, k));
        text += "${}";
        j = k + 1;
      } else {
        text += src[j];
        j += 1;
      }
    }
    out.push({ literal: true, text, interpolations });
  }
  return out;
}

const tablesRead = (sql: string) => [...sql.matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]!.toLowerCase());
const tablesWritten = (sql: string) => [...sql.matchAll(/\binsert\s+into\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]!.toLowerCase());

/**
 * Every identifier a query names, wherever it stands (F-D): after from or join, after a comma (a comma join), or quoted.
 * String literals and ${...} placeholders go first, so a value such as 'contact' is not a name. A word after a dot
 * (alias.column) is a column, and is skipped.
 */
const namesIn = (sql: string) =>
  [...sql.toLowerCase().replace(/'(?:[^']|'')*'/g, "''").replace(/\$\{\}/g, " ").matchAll(/"([a-z_][a-z0-9_]*)"|(?<![.\w])([a-z_][a-z0-9_]*)(?![\w])/g)].map((m) => m[1] ?? m[2]!);

/** Every table the migrations create. */
function migrationTables(): Set<string> {
  const dir = join(process.cwd(), "db", "migrations");
  const names = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    for (const m of readFileSync(join(dir, file), "utf8").matchAll(/create table (?:if not exists )?"?([a-z_][a-z0-9_]*)"?/gi)) names.add(m[1]!.toLowerCase());
  }
  return names;
}

/** Words that equal a table name but are a column or alias in these queries. Each one needs its reason here. */
const ALLOWED_WORDS: readonly string[] = [];

describe("server/public-links.ts SQL (F-D)", () => {
  const found = queries(SRC);

  it("finds every query call, and each passes its SQL as a literal", () => {
    expect(found.length).toBeGreaterThanOrEqual(9);
    expect(found.length).toBe((SRC.match(/\.query\s*[<(]/g) ?? []).length);
    expect(found.filter((q) => !q.literal).map((q) => q.text)).toEqual([]);
  });

  it("reads exactly the allowed tables, and writes only consent and signature rows", () => {
    const read = new Set(found.flatMap((q) => tablesRead(q.text)));
    expect([...read].sort()).toEqual(READS);
    expect([...new Set(found.flatMap((q) => tablesWritten(q.text)))].sort()).toEqual(WRITES);
    expect(found.filter((q) => /\b(?:update|delete|truncate|alter|drop|grant|create|copy)\b/i.test(q.text)).map((q) => q.text)).toEqual([]);
  });

  it("puts nothing into SQL text but ISO_US(\"column\"), and nothing from the request", () => {
    const interpolations = found.flatMap((q) => q.interpolations);
    expect(interpolations.length).toBeGreaterThan(0);
    expect(interpolations.filter((x) => !/^ISO_US\("[a-z_.]+"\)$/.test(x))).toEqual([]);
    expect(found.filter((q) => /\breq\b|\bbody\b|\bparams\b|\bheaders\b/.test(q.text)).map((q) => q.text)).toEqual([]);
  });

  it("names no migration table outside READS and WRITES, in any position (F-D: comma joins, quoted names)", () => {
    const tables = migrationTables();
    expect(tables.has("company") && tables.has("agreement_signature")).toBe(true);
    const allowed = new Set([...READS, ...WRITES, ...ALLOWED_WORDS]);
    const named = [...new Set(found.flatMap((q) => namesIn(q.text)).filter((w) => tables.has(w)))].sort();
    expect(named.filter((w) => !allowed.has(w))).toEqual([]);
  });

  it("calls no SECURITY DEFINER function, and uses only the known helpers from other server modules", () => {
    for (const q of found) for (const fn of DEFINERS) expect(q.text, fn).not.toContain(fn);
    const imported = [...SRC.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"\.\/[^"]+"/g)].flatMap((m) => m[1]!.split(",").map((s) => s.replace(/\btype\b/, "").trim()).filter(Boolean));
    expect(imported.sort()).toEqual(IMPORTS);
  });

  it("the scanner catches what it names (not vacuous)", () => {
    const bad = queries([
      "await c.query(sql, []);",
      "await c.query<{ a: string }>(`select ${req.query.x} from contact join membership m on true`, []);",
      'await c.query("insert into audit_event (x) values (1)");',
    ].join("\n"));
    expect(bad.map((q) => q.literal)).toEqual([false, true, true]);
    expect(bad[1]!.interpolations).toEqual(["req.query.x"]);
    expect(tablesRead(bad[1]!.text)).toEqual(["contact", "membership"]);
    expect(tablesWritten(bad[2]!.text)).toEqual(["audit_event"]);
  });

  it("the stricter scan catches a comma join, a quoted name and a name in any position (not vacuous)", () => {
    const tables = migrationTables();
    const comma = namesIn("select name from company co, contact ct where co.id = ct.company_id");
    expect(comma.filter((w) => tables.has(w))).toEqual(["company", "contact"]);
    expect(namesIn('select 1 from company where exists (select 1 from "contact" c)').filter((w) => tables.has(w))).toEqual(["company", "contact"]);
    expect(namesIn("select 'contact' as kind from company").filter((w) => tables.has(w))).toEqual(["company"]);
    expect(namesIn("select x from company c join membership m on m.company_id = c.id").filter((w) => tables.has(w))).toEqual(["company", "membership"]);
  });
});
