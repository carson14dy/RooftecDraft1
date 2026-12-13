// The address map of the office shell (A4; plan 4.1, "Links during the build"; plan 1.2). The shell template links
// to design files (Pipeline, Tools with the fragment #tool-inbox); the office layout turns each into an app address
// here. Until a page is replaced, its link leads to the old screen that does that job today; once its task lands, the
// page joins REPLACED and the link leads to its plan 1.2 address. A link stays a plain `<a href>`: only the address
// changes, so opening it in a new tab or copying it works as for any link.
//
// Pure functions and tables; unit tested in tests/unit/shell-links.test.ts.

/** The eight tabs of the left nav card, in the design's order, with the design file each opens. */
export const NAV = [
  { key: "dashboard", file: "Artboard-brj7", label: "Dashboard" },
  { key: "pipeline", file: "Pipeline", label: "Pipeline" },
  { key: "maps", file: "Maps", label: "Maps" },
  { key: "canvass", file: "Canvass", label: "Canvass" },
  { key: "pricebook", file: "Pricebook", label: "Pricebook" },
  { key: "tools", file: "Tools", label: "Tools" },
  { key: "teamhub", file: "TeamHub", label: "Team Hub" },
  { key: "index", file: "Index", label: "Index" },
] as const;
export type NavKey = (typeof NAV)[number]["key"];

/** The nav tab each design file marks as current (the design's PAGE.nav; a unit test reads every logic file). */
export const NAV_OF: Readonly<Record<string, NavKey | null>> = {
  "Artboard-brj7": "dashboard",
  Pipeline: "pipeline",
  "Survey2-Project": "pipeline",
  "Project-Lead": "pipeline",
  "Project-Measure": "pipeline",
  "Survey2-Quote": "pipeline",
  "Project-Agreement": "pipeline",
  "Project-Payments": "pipeline",
  "Project-Materials": "pipeline",
  "Project-Production": "pipeline",
  "Project-Closeout": "pipeline",
  Maps: "maps",
  Canvass: "canvass",
  Pricebook: "pricebook",
  Tools: "tools",
  TeamHub: "teamhub",
  "TeamHub-Customers": "teamhub",
  "TeamHub-People": "teamhub",
  CustomerDrawer: "teamhub",
  Index: "index",
  Reports: null,
  Settings: null,
  _Shell: null,
};

/**
 * The old screen that does each design file's job today (the screens of design draft 1 under the old-screens layout).
 * Where no old screen exists, the nearest one: the old shell's own "Planned" page for that item, or the page that
 * holds the part (Index's export is on the old Settings page). Carson may move any of these (open question in A4.md).
 * A51 step 1 (2026-12-13): a replaced file never reaches its entry here, so the entries that named an old Planned page or
 * the old map now name the live page instead; only Field-Sales (A40) and the Team Hub's People and conversations
 * (A46, A44b), all parked, still lead to an old screen.
 */
export const OLD: Readonly<Record<string, string>> = {
  "Artboard-brj7": "/",
  Reports: "/reports",
  Settings: "/settings",
  SignIn: "/sign-in",
  Pipeline: "/pipeline",
  "Survey2-Project": "/pipeline",
  "Project-Lead": "/pipeline",
  "Project-Measure": "/pipeline",
  "Survey2-Quote": "/pipeline",
  "Project-Agreement": "/pipeline",
  "Project-Payments": "/pipeline",
  "Project-Materials": "/pipeline",
  "Project-Production": "/pipeline",
  "Project-Closeout": "/pipeline",
  Document: "/pipeline",
  "Field-Sales": "/map",
  "Survey2-Crew": "/crew",
  "Customer-Link": "/pipeline",
  Maps: "/maps",
  Canvass: "/canvass",
  "Canvass-Phone": "/canvass/phone",
  Pricebook: "/pricebook",
  Tools: "/tools",
  TeamHub: "/planned/team",
  "TeamHub-Customers": "/pipeline",
  "TeamHub-People": "/planned/team",
  CustomerDrawer: "/pipeline",
  Index: "/settings#st-backup",
};

/** The design files whose new page is live in this build. A25a: the Dashboard (its link leads to "/"); A49: Settings; A27a: the Pipeline ("/pipeline", which reads #stage-<group> and #step=<step>); A21: Tools; A45: Customers and the customer panel (Team Hub reaches Customers until A44b; People keeps its old address). A28: the job's Overview (its link leads to /projects/:id); A30: the job's Measure tab (/projects/:id/measure); A29: the Lead page (its link leads to /projects/:id, which sends a job in a lead step to /projects/:id/lead). A31a: the job's Quote (/projects/:id/quote). A35a: the job's Materials tab (its link leads to /projects/:id/materials). A32: the stored document (its link leads to /documents/:id). A48b: Reports (its link leads to /reports). A47: the Index (its link leads to /index, which reads #tab=…&q=…&source=…). A43b: the Pricebook (/pricebook). A38: the customer's link (its link leads to /l). A37: the job's Closeout tab (its link leads to /projects/:id/closeout). A36a-1: the job's Production tab (its link leads to /projects/:id/production). A34d2: the job's Payments tab (its link leads to /projects/:id/payments; joined here in A51 step 1, it was reached before through OLD_JOB_TAB). */
export const REPLACED: ReadonlySet<string> = new Set<string>(["Artboard-brj7", "Settings", "Pipeline", "Tools", "TeamHub", "TeamHub-Customers", "CustomerDrawer", "Survey2-Project", "Survey2-Quote", "Project-Lead", "Project-Measure", "Project-Materials", "Document", "Canvass", "Canvass-Phone", "Reports", "Index", "Pricebook", "Customer-Link", "Project-Production", "Project-Closeout", "Project-Payments"]);

/**
 * The old screens that do a job tab's work today, kept by the job: a design link to one of these tabs that names its job (#job=…) leads to the old
 * screen of that job, not to the Pipeline (A28: the Overview is replaced, so the other tabs are reached from its frame). The Production, Materials
 * and Closeout tabs have no old screen of their own: their "Planned" pages hold no job. Removed from here as each tab's task replaces its page.
 */
const OLD_JOB_TAB: Readonly<Record<string, string>> = {
  "Project-Agreement": "/agreement",
};

/** The design's fragment as key=value pairs (split on &, then on the first =, as the design reads it). */
function hashParams(hash: string): Map<string, string> {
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

const PROJECT_TAB: Readonly<Record<string, string>> = {
  "Survey2-Project": "",
  "Project-Lead": "",
  "Project-Measure": "/measure",
  "Survey2-Quote": "/quote",
  "Project-Agreement": "/agreement",
  "Project-Payments": "/payments",
  "Project-Materials": "/materials",
  "Project-Production": "/production",
  "Project-Closeout": "/closeout",
};

const FIXED: Readonly<Record<string, string>> = {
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
};

const seg = encodeURIComponent;

/**
 * A replaced page's plan 1.2 address for a design link (path and query; the fragment is the page's own and stays).
 * A project link without a job has no page of its own: it goes to the Pipeline.
 */
export function newAddress(file: string, hash: string): string | null {
  const h = hashParams(hash);
  if (file in FIXED) return FIXED[file]!;
  if (file in PROJECT_TAB) {
    const job = h.get("job");
    return job ? `/projects/${seg(job)}${PROJECT_TAB[file]}` : "/pipeline";
  }
  switch (file) {
    case "Settings": {
      const raw = hash.replace(/^#/, "").split("&")[0] ?? "";
      if (/^set-/.test(raw)) return "/settings/rates";
      return /^[a-z][a-z0-9-]*$/.test(raw) ? `/settings/${seg(raw)}` : "/settings";
    }
    case "SignIn":
      return h.get("state") === "invite" ? "/set-password" : "/sign-in";
    case "Document": {
      const doc = h.get("doc");
      return doc ? `/documents/${seg(doc)}` : "/pipeline";
    }
    case "Tools": {
      const t = /^#?tool-([a-z0-9-]+)/.exec(hash)?.[1];
      return t ? `/tools/${seg(t)}` : "/tools";
    }
    case "CustomerDrawer": {
      const c = h.get("customer");
      return c ? `/team/customers?customer=${seg(c)}` : "/team/customers";
    }
    default:
      return null;
  }
}

/**
 * The app address for a link in the shell, given the design file it names and its fragment: the new page when that
 * page is replaced, else the old screen (without the design's fragment, which the old screen does not read; the Maps
 * storm tab is kept).
 */
export function shellHref(file: string, hash = "", replaced: ReadonlySet<string> = REPLACED): string {
  // A45: the Team Hub is live for its Customers tab only; a link into a conversation (#chat=…, the Dashboard's "Message team") keeps its old
  // address until the conversations land (A44b), rather than opening the customer list.
  const chatLink = file === "TeamHub" && hashParams(hash).has("chat");
  if (replaced.has(file) && !chatLink) {
    const to = newAddress(file, hash);
    if (to) return to + (file in PROJECT_TAB || file === "Document" || file === "CustomerDrawer" ? "" : hash);
  }
  if (file === "Maps" && hashParams(hash).has("storms")) return `/maps${hash}`;
  const job = file in OLD_JOB_TAB ? hashParams(hash).get("job") : undefined;
  if (job) return `/projects/${seg(job)}${OLD_JOB_TAB[file]}`;
  return OLD[file] ?? "/";
}

/** The nav tab an app address belongs to (plan 1.2 addresses), for the tab marked current. */
export function navFor(pathname: string): NavKey | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/") return "dashboard";
  if (p === "/pipeline" || p.startsWith("/projects/")) return "pipeline";
  if (p === "/maps" || p.startsWith("/maps/")) return "maps";
  if (p === "/canvass") return "canvass";
  if (p === "/pricebook") return "pricebook";
  if (p === "/tools" || p.startsWith("/tools/")) return "tools";
  if (p === "/team" || p.startsWith("/team/")) return "teamhub";
  if (p === "/index") return "index";
  return null;
}
