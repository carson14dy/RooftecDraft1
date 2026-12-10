import { formatJobNumber, normalizeAddress } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can } from "./authorize";
import { JOB_SCOPE, scopeParam } from "./customers";
import { searchDocuments } from "./documents";
import type { Handler } from "./http";
import { searchNotes } from "./tools/notes";

/**
 * Search (A20b): one registry of search groups and one route, GET /api/search?q=<text>&in=<comma list of group keys>.
 *
 * The six groups of the shell's "Search in" list come back in a fixed order, only those asked for; a key in `in=` that is not one of
 * the six is ignored, and when none is left (or `in=` is absent or empty) all six come back. A query under two characters (after
 * control characters are stripped and the rest trimmed) answers every group empty. Each group holds at most 8 rows of { id, title, subtitle, href }: no phone, email,
 * amount, owner name from a public source or mailing address. Search never reads the City stores (A15c).
 *
 * The route is guarded by project.read, the check that opens a job (GET /projects/:id), and every row it returns is a job the
 * caller may open or a place that leads to one. Row-level security and the company filter keep other companies out.
 * A later task adds a group by replacing its entry's `run` (notes A21, documents A32, messages A44a).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export const SEARCH_KEYS = ["jobs", "customers", "addresses", "messages", "notes", "documents"] as const;
export type SearchKey = (typeof SEARCH_KEYS)[number];
export interface SearchRow {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}
export const GROUP_CAP = 8;
export const MIN_QUERY = 2;

export interface ParsedQuery {
  /** The trimmed text; empty when it is too short to search. */
  text: string;
  /** The job number when the text is "P-1045", "p1045", "p 1045" or "1045". */
  jobNumber: number | null;
  /** The address key of domain/leads normalizeAddress, or null. */
  normalized: string | null;
}

export function parseQuery(raw: unknown): ParsedQuery {
  // A NUL (and any other control character) is stripped first: PostgreSQL refuses a NUL in a text parameter, which would be a 500.
  const text = typeof raw === "string" ? raw.replace(/\p{Cc}/gu, "").trim().slice(0, 100) : "";
  if (text.length < MIN_QUERY) return { text: "", jobNumber: null, normalized: null };
  const m = /^(?:p\s*-?\s*)?(\d{1,9})$/i.exec(text);
  const n = m ? Number(m[1]) : null;
  return { text, jobNumber: n !== null && n >= 1 && n <= 2147483647 ? n : null, normalized: normalizeAddress(text) };
}

/** The groups asked for, in the fixed order. Unknown keys are ignored; with none left (or no list) all six come back. */
export function parseGroups(raw: unknown): SearchKey[] {
  if (typeof raw !== "string") return [...SEARCH_KEYS];
  const asked = new Set(raw.split(",").map((s) => s.trim().toLowerCase()));
  const picked = SEARCH_KEYS.filter((k) => asked.has(k));
  return picked.length ? picked : [...SEARCH_KEYS];
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;

interface Ctx {
  c: pg.PoolClient;
  actor: Actor;
  q: ParsedQuery;
}
interface Group {
  key: SearchKey;
  run(ctx: Ctx): Promise<SearchRow[]>;
}

const addressLine = (r: { address_line: string | null; unit: string | null; city: string | null }) =>
  [[r.address_line, r.unit ? `#${r.unit}` : null].filter(Boolean).join(" "), r.city].filter(Boolean).join(", ");

const none = async () => [] as SearchRow[];

export const REGISTRY: Group[] = [
  {
    key: "jobs",
    async run({ c, q }) {
      // Two arms, each able to use its own index: the exact job number, and the trigram indexes on the address (property_address_trgm,
      // property_normalized_address_trgm). An OR across the join would use neither. The number match sorts first.
      const { rows } = await c.query(
        `select p.id, p.job_number, pr.address_line, pr.unit, pr.city
           from (
                  (select p.id, 0 as rank, p.created_at from project p
                    where p.company_id = app_company_id() and p.job_number = $1::int and p.deleted_at is null
                    limit $4)
                  union all
                  (select p.id, 1 as rank, p.created_at from property pr
                     join project p on p.property_id = pr.id and p.company_id = pr.company_id
                    where pr.company_id = app_company_id() and (lower(pr.address_line) like lower($2) or pr.normalized_address like $3) and p.deleted_at is null
                    order by p.created_at desc limit $4)
                ) h
           join project p on p.id = h.id join property pr on pr.id = p.property_id and pr.company_id = p.company_id
          where p.company_id = app_company_id()
          group by p.id, pr.id
          order by min(h.rank), p.created_at desc limit $4`,
        [q.jobNumber, like(q.text), q.normalized ? like(q.normalized) : like(q.text), GROUP_CAP],
      );
      return rows.map((r) => ({ id: r.id, title: formatJobNumber(r.job_number), subtitle: addressLine(r), href: `/projects/${r.id}` }));
    },
  },
  {
    key: "customers",
    async run({ c, actor, q }) {
      // One row per customer (a contact, or the survivor of a merged group), in the actor's job scope (customers.ts: Sales see their own jobs only).
      if (!can(actor, "customer.read")) return [];
      const { rows } = await c.query(
        `with scoped as (
           select ct.id, ct.name, ct.created_at, coalesce(ct.merged_into, ct.id) as survivor from contact ct
            where ct.company_id = app_company_id()
              and exists (select 1 from project_contact pc join project p on p.id = pc.project_id where pc.contact_id = ct.id and ${JOB_SCOPE})
         ), hit as (select distinct survivor from scoped where lower(name) like lower($2))
         select h.survivor as id,
                case when $1::text is null then (select sv.name from contact sv where sv.id = h.survivor)
                     else (select s.name from scoped s where s.survivor = h.survivor order by (s.id = s.survivor) desc, s.created_at, s.id limit 1) end as name,
                j.job_number, pr.address_line, pr.unit, pr.city
           from hit h
           join lateral (select p.job_number, p.property_id from project_contact pc join project p on p.id = pc.project_id
                          where pc.contact_id in (select s.id from scoped s where s.survivor = h.survivor) and ${JOB_SCOPE}
                          order by p.job_number limit 1) j on true
           join property pr on pr.id = j.property_id
          order by 2, h.survivor limit $3`,
        [scopeParam(actor), like(q.text), GROUP_CAP],
      );
      return rows.map((r) => ({
        id: r.id,
        title: r.name,
        subtitle: [formatJobNumber(r.job_number), addressLine(r)].filter(Boolean).join(" · "),
        href: `/team/customers?customer=${r.id}`,
      }));
    },
  },
  {
    key: "addresses",
    async run({ c, actor, q }) {
      const { rows } = await c.query(
        `select pr.id, pr.address_line, pr.unit, pr.city,
                (select p.id from project p where p.property_id = pr.id and p.status = 'open' order by p.created_at desc limit 1) as open_job
           from property pr
          where pr.company_id = app_company_id() and pr.address_line is not null
            and (lower(pr.address_line) like lower($1) or pr.normalized_address like $2)
            and ($3::boolean or exists (select 1 from project p where p.property_id = pr.id and p.company_id = pr.company_id and p.status = 'open'))
          order by pr.address_line limit $4`,
        [like(q.text), q.normalized ? like(q.normalized) : like(q.text), can(actor, "property.read"), GROUP_CAP],
      );
      const out: SearchRow[] = [];
      for (const r of rows) {
        const href = r.open_job ? `/projects/${r.open_job}` : can(actor, "property.read") ? `/properties/${r.id}` : null;
        if (href) out.push({ id: r.id, title: [r.address_line, r.unit ? `#${r.unit}` : null].filter(Boolean).join(" "), subtitle: r.city ?? "", href });
      }
      return out;
    },
  },
  { key: "messages", run: none },
  { key: "notes", run: searchNotes },
  {
    key: "documents",
    // A32: stored documents by kind title or job number; each row passes the list's per-row checks, so no role finds a paper it may not open.
    async run({ c, actor, q }) {
      return searchDocuments(c, actor, q, GROUP_CAP);
    },
  },
];

export function registerSearchRoutes(api: express.Router, route: Route): void {
  api.get("/search", route("project.read", async (req, actor, c) => {
    const q = parseQuery(req.query.q);
    const wanted = parseGroups(req.query.in);
    const groups: Array<{ key: SearchKey; rows: SearchRow[] }> = [];
    for (const g of REGISTRY) {
      if (!wanted.includes(g.key)) continue;
      groups.push({ key: g.key, rows: q.text ? (await g.run({ c, actor, q })).slice(0, GROUP_CAP) : [] });
    }
    return { body: { groups } };
  }));
}
