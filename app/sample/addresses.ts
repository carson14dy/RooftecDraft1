// The sample test build's addresses (plan 1.2, Stage 1 of plan 1.3). Test builds only: the production app never
// imports app/sample/. One row per pinned design file: the address the app serves it at, and how a design link
// (`<File>.dc.html#…`) becomes that address. The hash is the design's own and is always kept; the path carries
// the one value the plan's address names (the job, the document, the settings pane, the tool).
//
// Pure functions, no DOM: unit tested in tests/unit/sample-addresses.test.ts.

/** The office and project-frame boards (generated meta.layout "office" or "project"): `?customer=` opens the panel. */
export const OFFICE = new Set([
  "Artboard-brj7",
  "Reports",
  "Settings",
  "Pipeline",
  "Survey2-Project",
  "Project-Lead",
  "Project-Measure",
  "Survey2-Quote",
  "Project-Agreement",
  "Project-Payments",
  "Project-Materials",
  "Project-Production",
  "Project-Closeout",
  "Maps",
  "Canvass",
  "Pricebook",
  "Tools",
  "TeamHub",
  "TeamHub-Customers",
  "TeamHub-People",
  "CustomerDrawer",
  "Index",
  "_Shell",
]);

/** Project-frame boards and the tab segment each takes under /projects/:job (plan 1.2). "" is the Overview. */
export const PROJECT_TAB: Record<string, string> = {
  "Survey2-Project": "",
  "Project-Lead": "",
  "Project-Measure": "measure",
  "Survey2-Quote": "quote",
  "Project-Agreement": "agreement",
  "Project-Payments": "payments",
  "Project-Materials": "materials",
  "Project-Production": "production",
  "Project-Closeout": "closeout",
};

/**
 * The job each project board shows when its hash names none (the design's PAGE.defaultJob; a unit test reads each
 * logic file and fails if one differs). Sample data: this file is in test builds only.
 */
export const DEFAULT_JOB: Record<string, string> = {
  "Survey2-Project": "P-1039",
  "Project-Lead": "P-1045",
  "Project-Measure": "P-1041",
  "Survey2-Quote": "P-1041",
  "Project-Agreement": "P-1039",
  "Project-Payments": "P-1032",
  "Project-Materials": "P-1036",
  "Project-Production": "P-1036",
  "Project-Closeout": "P-1032",
};

/** The document the Document board shows when its hash names none (Document logic, `o.doc === undefined`). */
export const DEFAULT_DOC = "contract-1039";

/** Fixed addresses (plan 1.2). The parameterised ones are worked out in addressFor. `_Shell` is the shell template. */
export const FIXED: Record<string, string> = {
  "Artboard-brj7": "/",
  Reports: "/reports",
  Pipeline: "/pipeline",
  "Field-Sales": "/sales",
  "Survey2-Crew": "/crew",
  "Customer-Link": "/l",
  Maps: "/maps",
  Canvass: "/canvass",
  "Canvass-Phone": "/canvass/phone",
  Pricebook: "/pricebook",
  TeamHub: "/team",
  "TeamHub-Customers": "/team/customers",
  "TeamHub-People": "/team/people",
  Index: "/index",
  _Shell: "/shell",
};

/** Every design file this build serves (28 boards and the shell template). */
export const FILES = [
  ...Object.keys(FIXED),
  ...Object.keys(PROJECT_TAB),
  "Settings",
  "SignIn",
  "Document",
  "Tools",
  "CustomerDrawer",
].sort();

/** The design's hash as key=value pairs (the same reading as the design's kit: split on &, then on the first =). */
export function hashParams(hash: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const kv of hash.replace(/^#/, "").split("&")) {
    const i = kv.indexOf("=");
    if (i <= 0) continue;
    try {
      out.set(decodeURIComponent(kv.slice(0, i)), decodeURIComponent(kv.slice(i + 1)));
    } catch {
      // a malformed pair is skipped, as the design does
    }
  }
  return out;
}

const seg = (v: string) => encodeURIComponent(v);
const bare = (hash: string) => hash.replace(/^#/, "");

/**
 * The app address for a design link: `file` is the board name without `.dc.html`, `hash` its fragment (with or
 * without '#'). Returns the path and query; the caller keeps the hash as it was. Null for a name that is not a board.
 */
export function addressFor(file: string, hash: string): string | null {
  const h = hashParams(hash);
  if (file in FIXED) return FIXED[file]!;
  if (file in PROJECT_TAB) {
    const job = h.get("job") || DEFAULT_JOB[file]!;
    const tab = PROJECT_TAB[file]!;
    return `/projects/${seg(job)}${tab ? "/" + tab : ""}`;
  }
  switch (file) {
    case "Settings": {
      // "#rates", "#roles", … name a pane; "#set-…" rings one setting (the design opens the Rates pane for it).
      const raw = bare(hash).split("&")[0] ?? "";
      if (/^set-/.test(raw)) return "/settings/rates";
      return /^[a-z][a-z0-9-]*$/.test(raw) ? `/settings/${seg(raw)}` : "/settings";
    }
    case "SignIn":
      return h.get("state") === "invite" ? "/set-password" : "/sign-in";
    case "Document":
      return `/documents/${seg(h.get("doc") || DEFAULT_DOC)}`;
    case "Tools": {
      const t = /^tool-([a-z0-9-]+)/.exec(bare(hash))?.[1];
      return t ? `/tools/${seg(t)}` : "/tools";
    }
    case "CustomerDrawer":
      return `/team/customers?customer=${seg(h.get("customer") ?? "")}`;
    default:
      return null;
  }
}

/** The board name in a design link's path (`…/Pipeline.dc.html`), or null. */
export function boardInPath(pathname: string): string | null {
  const m = /\/([A-Za-z0-9_-]+)\.dc\.html$/.exec(pathname);
  return m && FILES.includes(m[1]!) ? m[1]! : null;
}

/** The route table: path pattern (React Router) → the board it serves. "Survey2-Project" stands for the Overview pair. */
export const ROUTES: [string, string][] = [
  ["/", "Artboard-brj7"],
  ["reports", "Reports"],
  ["settings/:pane?", "Settings"],
  ["sign-in", "SignIn"],
  ["set-password", "SignIn"],
  ["pipeline", "Pipeline"],
  ["projects/:job", "Survey2-Project"],
  ["projects/:job/measure", "Project-Measure"],
  ["projects/:job/quote", "Survey2-Quote"],
  ["projects/:job/agreement", "Project-Agreement"],
  ["projects/:job/payments", "Project-Payments"],
  ["projects/:job/materials", "Project-Materials"],
  ["projects/:job/production", "Project-Production"],
  ["projects/:job/closeout", "Project-Closeout"],
  ["documents/:doc", "Document"],
  ["sales", "Field-Sales"],
  ["crew", "Survey2-Crew"],
  ["l", "Customer-Link"],
  ["maps", "Maps"],
  ["canvass", "Canvass"],
  ["canvass/phone", "Canvass-Phone"],
  ["pricebook", "Pricebook"],
  ["tools/:tool?", "Tools"],
  ["team", "TeamHub"],
  ["team/customers", "TeamHub-Customers"],
  ["team/people", "TeamHub-People"],
  ["index", "Index"],
  ["shell", "_Shell"],
];

/** The route id for a route table row (React Router needs one per row when rows share a module). */
export const routeId = (path: string) => "sample:" + (path === "/" ? "home" : path.replace(/[/:?]+/g, "-").replace(/-$/, ""));

export interface Pick {
  file: string;
  /** The hash to set before the board mounts (the path names a value the hash does not), or null to leave it. */
  hash: string | null;
}

/**
 * Which board an address shows, and the hash the board should read. `routePath` and `routeFile` are a route table row,
 * `params` the route params, `search` the query, `hash` the current fragment. `overview` decides the Overview pair
 * for a job: the design's own rule (shJobHref) sends a lead or inspection job to Project-Lead.
 */
export function pickBoard(
  routePath: string,
  routeFile: string,
  params: Record<string, string | undefined>,
  search: string,
  hash: string,
  overview: (job: string) => "Survey2-Project" | "Project-Lead",
): Pick {
  const q = new URLSearchParams(search);
  const h = hashParams(hash);
  // Plan 1.2: the customer panel is "a panel over any office page (?customer=)".
  if (q.has("customer") && OFFICE.has(routeFile)) {
    const id = q.get("customer") ?? "";
    return { file: "CustomerDrawer", hash: id && !h.has("customer") ? withFirst(hash, "customer", id) : null };
  }
  let file = routeFile;
  if (file in PROJECT_TAB) {
    const job = params.job ?? "";
    if (PROJECT_TAB[file] === "") file = overview(job);
    const hashJob = h.get("job");
    if (!hashJob && job && job !== DEFAULT_JOB[file]) return { file, hash: withFirst(hash, "job", job) };
    return { file, hash: null };
  }
  const empty = bare(hash) === "";
  switch (file) {
    case "Document": {
      const doc = params.doc ?? "";
      return { file, hash: !h.has("doc") && doc && doc !== DEFAULT_DOC ? withFirst(hash, "doc", doc) : null };
    }
    case "Settings":
      return { file, hash: empty && params.pane ? "#" + params.pane : null };
    case "Tools":
      return { file, hash: empty && params.tool ? "#tool-" + params.tool : null };
    case "SignIn":
      // /set-password is the invite state of the sign-in board (TeamHub-People links SignIn.dc.html#state=invite).
      return { file, hash: empty && routePath === "set-password" ? "#state=invite" : null };
    default:
      return { file, hash: null };
  }
}

/** The hash with key=value first, the rest kept. */
function withFirst(hash: string, key: string, value: string): string {
  const rest = bare(hash);
  return "#" + encodeURIComponent(key) + "=" + encodeURIComponent(value) + (rest ? "&" + rest : "");
}
