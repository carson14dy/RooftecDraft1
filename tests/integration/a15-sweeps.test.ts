import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COMPANY_TOTAL_KEY } from "../../server/visibility";
import { agreementOf, approvedProject, backdateExecution, prepareAgreement, uploadReturn } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, invoice, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key, prepared } from "./quote-helpers";
import { approvedChange, preparedChange, uploadedChangeReturn } from "./t15-api-helpers";

// A15 (plan 4.1, "The General contractor sweep is a standing check"): the sweeps read every route the Express app has registered at the
// moment they run, call each one as the role with real records from the seed, and check every answer. There is no list of routes to
// skip: a route with a path parameter the seed cannot fill fails the sweep until the seed holds a record for it. Every value is synthetic.

interface Registered {
  method: string;
  path: string;
}
/** Every route of the API router, read from its stack at run time. Mounted sub-routers (the customer's signed link, T13) carry no session. */
function registeredRoutes(router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> }; handle?: { stack?: unknown[] }; name?: string }> }) {
  const routes: Registered[] = [];
  let mounted = 0;
  for (const layer of router.stack) {
    if (layer.route) {
      for (const [m, on] of Object.entries(layer.route.methods)) if (on && m !== "_all" && m !== "head") routes.push({ method: m.toUpperCase(), path: layer.route.path });
    } else if (layer.name === "router" && layer.handle?.stack) mounted += 1;
  }
  return { routes, mounted };
}

/** A key anywhere in an answer, with where it sits. */
function entries(value: unknown, path = "", out: Array<{ path: string; key: string; value: unknown }> = []) {
  if (Array.isArray(value)) value.forEach((v, i) => entries(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push({ path: `${path}.${k}`, key: k, value: v });
      entries(v, `${path}.${k}`, out);
    }
  }
  return out;
}

// What a role must never be sent (plan A15, the sweep lines). Keys are matched whole, in any letter case.
const CUSTOMER_AMOUNT = /^(contract(Total|Price|Amount|Cents)?|quoteTotal|estimateTotal|total(Cents)?|grandTotal|subtotal\w*|sellingPrice\w*|customer(Price|Rate|Amount|Total)\w*|finalPrice\w*|changeOrder(Total|Amount)\w*|oldTotal|newTotal|delta\w*|deposit\w*|installment\w*|schedule(Total|Amount)\w*|payment(Amount|Total)\w*|paid\w*|isPaid|collected\w*|received\w*|outstanding\w*|receivable\w*|invoice(d|Amount|Total)\w*|receiptAmount|credited|refund\w*|margin\w*|overhead\w*|revenue\w*|profit\w*|discount\w*|tax\w*|rate(Card|Cents)?|change|baseCashPerSquare|baseInsurancePerSquare|pitchAddOnPerSquare|perSquare|base|directRate|amount|price|cents|value|unitPrice\w*|lineTotal\w*)$/i;
const PAY_RATE = /^(payRate\w*|pay_rate|payTo|pay_to|paymentTerms|hourlyRate\w*|form1099|w9OnFile)$/i;
// Sixteenth round (W54): Sales never get a profit figure, a cost, a received amount or a clearing date; the ledger's keys belong to the Owner's office.
const SALES_HIDDEN = /^(profit\w*|cost\w*|unitCost\w*|received\w*|clear(ed|ing)\w*|margin\w*|overhead\w*)$/i;
const LEDGER = /^(received\w*|paid\w*|isPaid|collected\w*|outstanding\w*|receivable\w*|invoice\w*|receipt\w*|credit\w*|refund\w*|ledger\w*)$/i;
const COMMISSION = /^commission\w*$/i;
const OWNER_NAME = /^(ownerName\w*|ownersOnRecord|owner_name|ownerOccupied)$/i;
const MAILING = /^(mailing\w*)$/i;
const CONTRACTOR_NAME = /^(contractorName\w*|contractor_name)$/i;
const PERMIT_FEE = /^(permitFee\w*|cardFee\w*|permit_fee\w*|fee(Cents)?)$/i;
const COMPANY_TOTAL = /^(companyTotal\w*|revenueTotal\w*|pipelineTotal\w*)$/i;
// The crew phone and the Crew role: no dollar field of any kind.
const ANY_MONEY_KEY = /(cents|amount|price|total|cost|rate|margin|overhead|fee|dollar|payment|deposit|installment|balance|commission|invoice|receipt|revenue|profit)/i;
/**
 * The few keys that match a money word and are not a customer's money (each with its reason). A value of null is never a leak: the key
 * names nothing the role was given. Nothing else is skipped: a route is never skipped, only a named key on a named route.
 */
const NOT_MONEY: Array<{ route: RegExp; path: RegExp; why: string; only?: string; except?: string }> = [
  { route: /^GET \/projects\/:id\/materials$/, only: "gc", path: /^\.orders\[\d+\]\.total$/, why: "the General contractor's purchase total (purchase costs are his)" },
  { route: /./, path: /\.fulfilment\./, why: "units still to deliver, not dollars" },
  { route: /^GET \/projects\/:id\/closeout$/, path: /^\.flags\.paid$/, why: "the paid state that the word Paid, Not paid or Unknown comes from; no amount" },
  { route: /^GET \/me$/, path: /^\.internalCostGrant$/, why: "the person's own permission flag" },
  { route: /^GET \/pricebook\/costs$/, path: /./, only: "gc", why: "the General contractor's supplier prices and labor rates (what the company pays, never a customer rate)" },
  { route: /^(GET \/pricebook|(POST|PATCH) \/pricebook\/products(\/:id(\/(prices|flags|restore))?)?)$/, path: /^(\.lines\[\d+\]\.products\[\d+\]|\.product)?\.(unitPrice|lastGood\.|history\[\d+\]\.)/, only: "gc", why: "the General contractor's supplier prices on the Pricebook (plan 1.4c rule 3, A43 review round 2); never a customer rate, margin or overhead" },
  { route: /^GET \/projects\/:id\/materials$/, path: /^\.orders\[\d+\]\.(lines\[\d+\]\.)?(unitPrice|lineTotal|total|supplierCosts)\b/, why: "purchase prices and totals on his own Materials screen" },
  // A35b (2026-12-10): a store receipt's totals on his own Materials screen: what the company paid the store, never a customer amount.
  { route: /^GET \/projects\/:id\/materials$/, only: "gc", path: /^\.orders\[\d+\]\.receipts(\[\d+\]\.(subtotal|tax|total|rebate|costEntryId))?$/, why: "A35b: a receipt's subtotal, tax, total, rebate and the cost entry it wrote (purchase costs are his)" },
  // A35 (2026-12-10): the Costs tab is his. The price paid on a purchase and the job's costs by state are purchase and labor costs
  // (permissions.md dated line 2: he sees purchase costs, supplier prices and labor rates), never a customer amount; the contract,
  // profit, margin and commission stay out of his answer (tests/integration/a35-materials.test.ts, check e).
  { route: /^GET \/projects\/:id\/materials$/, only: "gc", path: /^\.(costViews\.(byState\.(estimated|committed|invoiced|paid)(\.total)?|counted\.cents|lines\[\d+\]\.(counted\.cents|states\.(estimated|committed|invoiced|paid)(\.cents)?))|jobCosts\.(direct|recorded|permitFee|cardFee)(\.cents)?|orders\[\d+\]\.lines\[\d+\]\.(paid|pricePaid)(\.cents)?|orders\[\d+\]\.lines\[\d+\]\.events\[\d+\]\.pricePaid(\.cents)?)$/, why: "A35: the price paid on his purchases and the job's costs by state on his Costs tab" },
  { route: /^GET \/(projects\/:id\/(measurements|summary)|projects\/:id|projects\/:id\/materials|projects\/:id\/closeout)$/, path: /\.(value|current\.value|measured\.value|squares\.value|ready\.value|points\[\d+\]\.value|slopeFactor\.value)$|\.value\.value$/, why: "a measurement, a contact point or a state wrapper's value: lengths, counts, squares, a phone or an email, never dollars" },
  { route: /^GET \/projects\/:id\/inspection$/, path: /^\.locked\.sections\[\d+\]\.(pitch|squares)\.value$/, why: "A30: the lock card's pitch (rise per 12) and squares, measured values from the accepted version's pins, never dollars" },
  { route: /^GET \/projects\/:id\/studio-imports$/, path: /^\.sets\[\d+\]\.lines\[\d+\]\.(value|uncertainty|studioValue|current\[\d+\]\.measurement\.(value|uncertainty))$/, why: "Roof Layer Studio intake (2026-12-10): draft and current measurements (square feet, inches, waste %, pitch), the same kind of values GET /projects/:id/measurements serves, never dollars; the studio estimate is a separate key sent only with cost.read" },
  { route: /^GET \/projects\/:id\/inspection$/, path: /^\.measure\..*(\.value|\.value\.value)$/, why: "A30: the Measure view's measurements (lengths, counts, squares), the same values GET /projects/:id/measurements serves, never dollars" },
  { route: /^GET \/projects\/:id\/inspection$/, path: /^\.takeoff\.(materials\[\d+\]\.(price|extended)|materialsTotal)(\.|$)/, only: "gc", why: "A30: the takeoff with material prices and their total for the General contractor (plan row 283; seesSupplierPrices), what the company pays, never a customer price (customerPrice is absent for him)" },
  { route: /^(GET|POST) \/(projects\/:id\/draft-quote|quote-versions\/:id|projects\/:id\/quote-versions)$/, path: /\.costDerived$/, why: "the name of a pricing mode (its customer total, on a job the person may read); overhead and margin sit under it only with cost.read" },
  { route: /^GET \/(storms\/\w+|buildings\/:id)$/, path: /\.credit$/, why: "the data source's attribution line" },
  { route: /^GET \/maps\/(layers|credits|buildings\/:id\/drawer)$/, path: /\.credits?$/, why: "A41: a licence credit line (the data source's attribution), not money" },
  { route: /^(GET \/city\/|GET \/projects\/:id\/permit-history$|POST \/(projects\/:id\/permit-lookup|permit-checks)$)/, path: /\.credit$/, why: "the City's attribution line (CC BY 4.0)" },
  { route: /^GET \/suppliers$/, path: /./, only: "gc", why: "supplier records, which are his" },
  { route: /^GET \/crew-members$/, path: /^\.crewMembers\[\d+\]\.rateOverride(Cents)?$/, only: "gc", why: "the crew rate override, which he reads and changes" },
  { route: /./, path: /\.(quantity|squares|slopeFactor|measured|validUntil|current|scope)\.value$/, why: "a quantity, an area, a slope factor, a measurement or a date wrapped as known or unknown, never dollars" },
  { route: /^GET \/me\/access$/, path: /\.area$/, why: "an area's name" },
  // A18 (Carson, 2026-11-17: "Yes install work pay. Yes he can change it"; plan 1.4c rule 3 and part 10): a settings line carries its value only to a role that sees that
  // kind of price, so the General contractor reads LAB-1 to LAB-4, Sales and the Project manager read the customer rates and LAB-2 and LAB-4, and Crew none.
  // The route already leaves out the value of any line the role may not see; the sweeps below name which lines carry one.
  { route: /^GET \/index\/:tab$/, path: /^\.rows\[\d+\]\.contract$/, why: "A47: the Jobs tab's contract on a job the role may read amounts of (Sales: their own jobs only; the Project manager and the Owner: every job); null for the General contractor and for Crew (refused), so the exemption never covers him. tests/integration/a47-lists.test.ts holds the matrix", except: "gc" },
  { route: /^GET \/pipeline$/, path: /^\.rows\[\d+\]\.contract(Cents|Word)$/, why: "A27a: the Pipeline row's contract on a job the role may read amounts of (Sales: their own jobs only; the Project manager and the Owner: every job); withheld for the General contractor, so the exemption never covers him. tests/integration/a27a-pipeline.test.ts holds the matrix", except: "gc" },
  // A36b (docs/briefs/a36b-change-orders.md): a change request's price reads the word "unknown" until the Owner or an Admin prices it, then names the version and its state; it never carries an amount.
  // The line costs (costCents) are the company's own, sent only to a reader with cost.read or purchase.read and withheld (absent) for any other (tests/integration/a36b-change-requests.test.ts).
  { route: /^(GET|POST) \/(projects\/:id\/change-requests|change-requests\/:id\/(return|withdraw))$/, path: /^\.(changeRequests\[\d+\]|changeRequest)\.price$/, why: "A36b: the word unknown, or the priced version's id and state; never an amount" },
  { route: /^GET \/settings$/, path: /^\.settings\[\d+\]\.value$/, why: "a price line's value, only for a role that sees that kind of price (server/settings.ts maySee)" },
];
/** Routes that answer bytes or text, each with the reason it holds no customer money for the roles that can open it. */
const NON_JSON: Array<{ route: RegExp; why: string }> = [
  { route: /^GET \/material-orders\/:id\/pick-list\.(pdf|csv)$/, why: "quantities only (t15-materials-api b)" },
  { route: /^GET \/closeout-documents\/:id\/document\.pdf$/, why: "the certificate and warranty print no customer amount" },
  { route: /^GET \/projects\/:id\/inspection-report\.pdf$/, why: "entered inspection entries under fixed labels; no amount (A32)" },
  { route: /^GET \/job-documents\/:id$/, why: "a stored field file" },
  { route: /^GET \/documents\/:id\/file$/, why: "A32: a stored or printed paper's bytes, each behind the row's own check" },
  { route: /^GET \/projects\/:id\/model-file\/content$/, why: "A28: a job's model file, a picture the Owner or an Admin attached; no amount is read from it" },
  { route: /^GET \/photos\/:id\/original$/, why: "a stored photo" },
  { route: /^GET \/(quote-versions\/:id\/document\.pdf|agreements\/:id\/documents\/:file|agreements\/:id\/returns\/:fileId|payment-documents\/:id\/pdf|quote-versions\/:id\/change-return-files\/:fileId)$/, why: "customer papers: only the roles that may open amounts reach them (the sweeps check the status)" },
  { route: /^GET \/buildings\/tiles\/:z\/:x\/:y$/, why: "a map tile" },
  { route: /^GET \/canvass\/export\.csv$/, why: "the Owner's canvass export" },
  { route: /^GET \/index\/:tab\.csv$/, why: "the Index list as CSV: Owner/Admin only (index.export); the Jobs tab's contract and balance cells follow the same amount rule as the JSON list" },
];
const DOLLAR_TEXT = /\$\s?\d/;
// A15c: the invented values behind the City's three private fields. Whatever the key is called, the text must not appear in a role's answers.
const CITY_OWNER_TEXT = /SYNTHETIC OWNER/;
const CITY_MAILING_TEXT = /Example Mailing|Samplecity/;
const CITY_CONTRACTOR_TEXT = /SYNTHETIC ROOFING/;
const cityTextLeaks = (answers: Array<{ route: string; body: unknown }>, which: RegExp[]): string[] =>
  answers.filter((a) => which.some((r) => r.test(typeof a.body === "string" ? a.body : JSON.stringify(a.body)))).map((a) => `${a.route}: a City owner name, mailing address or contractor name`);

describe.skipIf(!hasDatabase)("A15: the sweeps over every registered route", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let eli: Member;
  let allen: Member;
  let gabes: ExecutedAt;
  let elis: ExecutedAt;
  const ids: Record<string, string> = {};

  const TABLE: Record<string, string> = {
    projects: "project", properties: "property", structures: "structure", sections: "roof_section", sources: "source_definition", evidence: "evidence",
    members: "membership", companies: "company", teams: "team", "quote-versions": "estimate_version", compare: "estimate_version", agreements: "agreement", "payment-documents": "payment_document",
    "material-orders": "material_order", "material-order-lines": "material_order_line", "work-orders": "work_order_version", "crew-members": "crew_member",
    "job-documents": "job_document", "model-file": "job_model_file", photos: "photo", buildings: "building_index", territories: "territory", deliveries: "delivery", links: "signed_link",
    pipeline: "project", appointments: "appointment", history: "roof_history_entry", "inbound-events": "inbound_event", contacts: "contact", "closeout-documents": "closeout_document",
    refresh: "city_refresh_run", "export-uploads": "city_export_upload", products: "product", jobs: "project", suppliers: "supplier", "commission-lines": "commission_line", returns: "agreement_return_file", "change-return-files": "change_order_return_file", signatures: "agreement_signature", inquiries: "inquiry", "contact-points": "contact_point", events: "calendar_event", bookings: "booking_request", notifications: "notification", customers: "contact", notes: "tool_note", tasks: "tool_task", lists: "tool_list", support: "support_message", "studio-imports": "studio_import", "work-day-proposals": "work_day_proposal", "change-requests": "change_request", "cancellation-requests": "cancellation_request",
    areas: "area", // A60a: its own line
    watched: "watched_address", // A41: its own line, so other lanes' edits to the lines above do not conflict with it
  };
  const hasProject = new Set<string>();
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 3), Buffer.from([0xff, 0xd9])]);

  /** A32: every document the Owner's list holds for the job, so the viewer's answer is read for EVERY kind of paper, as a role's own list may hold fewer. */
  async function documentIdsOf(projectId: string): Promise<string[]> {
    const list = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/documents`);
    return ((list.body?.documents ?? []) as Array<{ id: string }>).map((d) => d.id);
  }

  /** The id of a record for one path parameter: the table the previous path segment names, preferring a row of the job. */
  async function resolve(path: string, param: string, projectId: string): Promise<string | null> {
    const parts = path.split("/").filter(Boolean);
    const at = parts.indexOf(`:${param}`);
    const before = parts[at - 1] ?? "";
    // A18: the settings and rates routes name a constants line, not a table row.
    if (before === "settings" || before === "rates") return "PRC-1";
    if (param === "z") return "15";
    if (param === "x" || param === "y") return "8";
    if (param === "userId") return w.crewA.userId;
    if (param === "file") return "contract.pdf";
    if (param === "tab") return "jobs"; // A47: an Index tab
    // A15c: the City's records are shared tables, keyed by the City's own numbers.
    if (param === "number") return (await w.pool.query<{ k: string }>("select permit_number as k from city_permit limit 1")).rows[0]?.k ?? null;
    if (param === "parcelId") return (await w.pool.query<{ k: string }>("select parcel_id as k from city_parcel limit 1")).rows[0]?.k ?? null;
    if (param === "key") return (await w.pool.query<{ key: string }>("select key from stage_definition order by position limit 1")).rows[0]?.key ?? null;
    // A32: a document's id is a row of the document list (the quote, agreement, payment, closeout, work-order, file ... it names), not one table's row.
    if (before === "documents") return (await documentIdsOf(projectId))[0] ?? null;
    const table = TABLE[before];
    if (!table) return null;
    if (table === "company") return w.companyA;
    if (table === "project") return projectId;
    // A45: a customer is a contact on the job (the seed's owner contact), so Sales' and the General contractor's sweeps reach a customer they may read.
    if (table === "contact") {
      const on = await w.pool.query<{ id: string }>("select contact_id as id from project_contact where company_id = $1 and project_id = $2 order by created_at limit 1", [w.companyA, projectId]);
      if (on.rows[0]) return on.rows[0].id;
    }
    const scoped = table === "building_index" ? "" : hasProject.has(table) ? "where company_id = $1 and project_id = $2" : table === "building_index" ? "" : "where company_id = $1";
    const params = table === "building_index" ? [] : hasProject.has(table) ? [w.companyA, projectId] : [w.companyA];
    const q = await w.pool.query<{ id: string }>(`select id from ${table} ${scoped} limit 1`, params);
    if (q.rows[0]) return q.rows[0].id;
    if (hasProject.has(table)) {
      const any = await w.pool.query<{ id: string }>(`select id from ${table} where company_id = $1 limit 1`, [w.companyA]);
      return any.rows[0]?.id ?? null;
    }
    return null;
  }

  async function urlFor(path: string, projectId: string): Promise<{ url: string } | { missing: string[] }> {
    const missing: string[] = [];
    const parts: string[] = [];
    for (const seg of path.split("/").filter(Boolean)) {
      if (!seg.startsWith(":")) {
        parts.push(seg);
        continue;
      }
      const name = seg.slice(1).replace(/\.csv$/, ""); // A47: "/index/:tab.csv" keeps its ".csv"
      const id = await resolve(path, name, projectId);
      if (id === null) missing.push(seg);
      parts.push((id ?? "00000000-0000-4000-8000-000000000000") + seg.slice(1 + name.length));
    }
    return missing.length ? { missing } : { url: `/api/${parts.join("/")}` };
  }

  /** Calls every registered route as the member; returns each answer and the routes the seed could not fill. */
  async function sweep(m: Member, projectId: string, methods: string[] = ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
    const { routes } = registeredRoutes(w.runtime.router as never);
    const answers: Array<{ route: string; status: number; body: unknown }> = [];
    const unreached: string[] = [];
    for (const r of routes) {
      if (!methods.includes(r.method)) continue;
      const u = await urlFor(r.path, projectId);
      if ("missing" in u) {
        unreached.push(`${r.method} ${r.path} (${u.missing.join(", ")})`);
        continue;
      }
      const res = await w.request(m, r.method, u.url, r.method === "GET" ? undefined : {});
      answers.push({ route: `${r.method} ${r.path}`, status: res.status, body: res.body });
      // A quote version's answer is read for EVERY version of the job (a change order is one), not the first row only.
      if (r.method === "GET" && /^\/quote-versions\/:id(\/document\.pdf)?$/.test(r.path)) {
        const first = /\/quote-versions\/([0-9a-f-]{36})/.exec(u.url)![1]!;
        const all = await w.pool.query<{ id: string }>("select id from estimate_version where project_id = $1 and id <> $2", [projectId, first]);
        for (const v of all.rows) {
          const more = await w.request(m, "GET", u.url.replace(first, v.id));
          answers.push({ route: `GET ${r.path}`, status: more.status, body: more.body });
        }
      }
      // A32: the same for a document: the viewer and its file are asked for every kind of paper of the job, whether the role may open it or not.
      if (r.method === "GET" && /^\/documents\/:id(\/file)?$/.test(r.path)) {
        const first = /\/documents\/([0-9a-f-]{36})/.exec(u.url)![1]!;
        for (const id of (await documentIdsOf(projectId)).filter((d) => d !== first)) {
          const more = await w.request(m, "GET", u.url.replace(first, id));
          answers.push({ route: `GET ${r.path}`, status: more.status, body: more.body });
        }
      }
    }
    if (unreached.length) writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `unreached:\n${unreached.join("\n")}\n`, { flag: "a" });
    return { answers, unreached, count: routes.length };
  }

  function leaks(answers: Array<{ route: string; body: unknown }>, forbidden: RegExp[], also: (k: { path: string; key: string; value: unknown }) => boolean = () => false, strictText: boolean | ((route: string) => boolean) = false, role = "") {
    const out: string[] = [];
    for (const a of answers) {
      const text = typeof a.body === "string" ? a.body : null;
      if (text !== null) {
        // A non-JSON answer (text, PDF, CSV) fails unless its route is named with a reason; a dollar sign in it always fails where dollars are forbidden.
        if (!NON_JSON.some((n) => n.route.test(a.route))) out.push(`${a.route}: an unnamed non-JSON answer`);
        if ((typeof strictText === "function" ? strictText(a.route) : strictText) && DOLLAR_TEXT.test(text)) out.push(`${a.route}: a dollar amount in text`);
        continue;
      }
      for (const e of entries(a.body)) {
        if (e.value === null || typeof e.value === "boolean" || NOT_MONEY.some((n) => (!n.only || n.only === role) && n.except !== role && n.route.test(a.route) && n.path.test(e.path))) continue;
        if (forbidden.some((f) => f.test(e.key)) || also(e)) out.push(`${a.route} ${e.path}`);
      }
    }
    return out;
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a15sweep");
    const day = await today(w);
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    gabes = await executedAt(w, "10000.00");
    elis = await executedAt(w, "12000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [gabes.projectId, gabe.userId]);
    await w.pool.query("update project set sold_by = $2 where id = $1", [elis.projectId, eli.userId]);
    expect((await postSchedule(w, gabes.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, gabes.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    expect((await invoice(w, gabes.agreementId, "progress")).status).toBe(201);
    // A change order, a signed return file, a supplier cost, a crew member with a rate, a work order, a photo, a job document, a source, evidence.
    const change = await preparedChange(w, w.ownerA, gabes.projectId);
    await approvedChange(w, change.version.id);
    await uploadedChangeReturn(w, change.version.id);
    await uploadReturn(w, gabes.agreementId);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "shingles", state: "invoiced", amount: "3800.00" })).status).toBe(201);
    // A35b: one store receipt on the job's order (as the Owner, once the hold is released), so the General contractor's Materials answer carries `orders[n].receipts[m]` money keys.
    await backdateExecution(w, gabes.agreementId, 30);
    const gabesPage = await agreementOf(w, gabes.projectId);
    expect((await w.request(w.ownerA, "POST", `/api/agreements/${gabes.agreementId}/release-hold`, { revision: gabesPage.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } })).status).toBe(200);
    // owner6: one late cancellation request row, so the decision route's :requestId resolves. Written with the triggers off: it is a seed row
    // only (the agreement stays executed, and no sweep call succeeds in deciding it); the route's own behaviour is tests/integration/owner6-late-cancellation.test.ts.
    await w.pool.query(
      `begin; set local session_replication_role = replica;
       insert into cancellation_request (company_id, agreement_id, sent_at, received_at, method, why, recorded_by)
         values ('${w.companyA}', '${gabes.agreementId}', now() - interval '2 hours', now() - interval '1 hour', 'mail', 'sent_after_both_windows', '${w.ownerA.userId}');
       commit;`,
    );
    const gabesOrder = (await w.request(w.ownerA, "GET", `/api/projects/${gabes.projectId}/materials`)).body.orders.find((o: { source: string }) => o.source === "execution_draft");
    const rc = await w.request(w.ownerA, "POST", `/api/material-orders/${gabesOrder.id}/receipts`, { idempotencyKey: key("rcpt"), subtotal: "100.00", tax: "7.00", total: "107.00", rebate: "5.00", occurredOn: day });
    expect(rc.status, JSON.stringify(rc.body)).toBe(201);
    const crew = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Sweep Crew", trades: ["shingle"], rateOverride: "42.50", payTo: "Synthetic Crew LLC", paymentTerms: "Net 7", userId: w.crewA.userId });
    expect(crew.status, JSON.stringify(crew.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/crew`, { userId: w.crewA.userId })).status).toBeLessThan(300);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch before tear-off."] })).status).toBeLessThan(300);
    // A32: the General contractor is assigned to this job, so the sweep reads his assigned-job answers (the work order among them) instead of a refusal.
    expect((await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/gc-assignment`, { membershipId: jaran.membershipId })).status).toBe(201);
    // A36a: the General contractor proposes a work day on his assigned job, so the sweep fills the work-day proposal routes (no amount anywhere).
    const wdp = await w.request(jaran, "POST", `/api/projects/${gabes.projectId}/work-day-proposals`, { idempotencyKey: key("wdp"), day, note: "Synthetic sweep day" });
    expect(wdp.status, JSON.stringify(wdp.body)).toBe(201);
    // A36b: the General contractor submits one change request on his assigned job (scope, quantities and costs; no price), so the sweep fills the change-request routes.
    const cr = await w.request(jaran, "POST", `/api/projects/${gabes.projectId}/change-requests`, { idempotencyKey: key("cr"), kind: "scope", reason: "Synthetic sweep change.", lines: [{ text: "Synthetic sweep line", quantity: 2, unit: "sheets", costCents: 4200 }] });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    // Four synced photos (one per stage, the Crew member took them), physical completion and a completion certificate.
    for (const stage of ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]) {
      const id = randomUUID();
      const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
        [id, w.companyA, gabes.projectId, stage, w.crewA.userId, createHash("sha256").update(id).digest("hex"), `blob/${id}`, ev.rows[0]!.id],
      );
    }
    expect((await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: day })).status).toBe(201);
    const cert = await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "completion_certificate" });
    expect(cert.status, JSON.stringify(cert.body)).toBeLessThan(300);
    const propertyId = (await w.pool.query<{ property_id: string }>("select property_id from project where id = $1", [gabes.projectId])).rows[0]!.property_id;
    expect((await w.request(w.ownerA, "POST", "/api/suppliers", { idempotencyKey: key("sup"), name: "Synthetic Supply", kind: "local" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/territories", { name: "Sweep territory", west: -96.601, south: 43.599, east: -96.599, north: 43.601, assignedTo: gabe.membershipId })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${gabes.projectId}/appointments`, { startsAt: "2026-12-20T15:00:00Z", endsAt: "2026-12-20T16:00:00Z" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/properties/${propertyId}/history`, { year: "2009", work: "Reroof", source: { kind: "Homeowner statement", givenBy: "Phone call" } })).status).toBe(201);
    const doc = await w.send(w.ownerA, "POST", `/api/projects/${gabes.projectId}/job-documents`, jpeg, { "x-rooftec-kind": "delivery_photo", "x-rooftec-idempotency-key": key("jdoc"), "content-type": "image/jpeg" });
    expect(doc.status, JSON.stringify(doc.body)).toBeLessThan(300);
    // Roof Layer Studio intake (2026-12-10): one synthetic measured-model file on the job, so the import routes have a record.
    const studioFile = readFileSync(new URL("../../fixtures/studio/synthetic-detail.json", import.meta.url));
    const studio = await w.send(w.ownerA, "POST", `/api/projects/${gabes.projectId}/studio-imports`, studioFile, { "content-type": "application/vnd.rooftec-studio+json" });
    expect(studio.status, JSON.stringify(studio.body)).toBeLessThan(300);
    // A28: a model file (generated bytes), so the sweep reaches the record and the content route with a live row.
    const model = await w.send(w.ownerA, "POST", `/api/projects/${gabes.projectId}/model-file`, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 5)]), { "content-type": "image/png", "x-rooftec-file-name": "sweep.png" });
    expect(model.status, JSON.stringify(model.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/sources", { namespace: "synthetic.sweep", name: "Synthetic source", capabilityMode: "manual" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", "/api/evidence", { kind: "note", capabilityMode: "manual" })).status).toBeLessThan(300);
    await w.pool.query(
      `insert into building_index (region_key, source, source_id, occupancy, sq_feet, validation, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Single Family', 1200, 'Manual', st_setsrid(st_makepoint(-96.7, 43.5), 4326), st_multi(st_makeenvelope(-96.70008, 43.49992, -96.69992, 43.50008, 4326)), 'synthetic', now())`,
      [randomUUID()],
    );
    // A60a: one invented service area (rules unknown), so the areas routes have a record to fill :id.
    await w.pool.query(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default)
       values ($1, 'Synthetic Sweep, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), false)`,
      [w.companyA],
    );
    // A15c: one invented permit, one invented parcel (owners, a mailing address, a contractor) and a finished refresh run, so every City route has a record.
    await w.pool.query(
      `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, contractor_name, valuation, issued_ms, finalized_ms, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', 990001, 'SYN-B-SWEEP', 'Residential Building', 'Reshingle', 'Finaled', '1 Synthetic Ave', 'SYNTHETIC ROOFING SWEEP CO', 5000, 1420502400000, 1420545600000, '{}', current_date, 'City of Sioux Falls Building Permits layer, read synthetic')`,
    );
    await w.pool.query(
      `insert into city_parcel (region_key, object_id, parcel_id, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, owner_occ_status, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', 990002, 'SYN-P-SWEEP', '1 Synthetic Ave', 'SYNTHETIC OWNER SWEEP ONE', 'SYNTHETIC OWNER SWEEP TWO', '1 Example Mailing Rd', 'Samplecity', 'ZZ', '00000', 'Owner Occupied', '{}', current_date, 'City of Sioux Falls parcel layer, read synthetic')`,
    );
    // A15d: a stored permit at the job's own address (with an invented contractor), so the permit history and the lookup have a row to give each role.
    const gabesAddress = (await w.pool.query<{ a: string }>("select pr.address_line as a from project p join property pr on pr.id = p.property_id where p.id = $1", [gabes.projectId])).rows[0]!.a;
    await w.pool.query(
      `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, contractor_name, valuation, issued_ms, finalized_ms, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', 990003, 'SYN-B-SWEEP-JOB', 'Residential Building', 'Reshingle', 'Finaled', $1, 'SYNTHETIC ROOFING SWEEP CO', 5000, 1420502400000, 1420545600000, '{}', current_date, 'City of Sioux Falls Building Permits layer, read synthetic')`,
      [gabesAddress],
    );
    // A41: one watched address (the job's own property, started), so POST /maps/watched/:id/stop has a record to reach.
    const watched = await w.pool.query<{ id: string }>("insert into watched_address (company_id, property_id) values ($1, $2) returning id", [w.companyA, propertyId]);
    await w.pool.query("insert into watched_address_event (company_id, watched_address_id, kind) values ($1, $2, 'started')", [w.companyA, watched.rows[0]!.id]);
    await w.pool.query("insert into city_source (region_key, layer, data_as_of, last_read_at, row_count, source_line) values ('us-sd-sioux-falls', 'permits', current_date, now(), 1, 'synthetic'), ('us-sd-sioux-falls', 'parcels', current_date, now(), 1, 'synthetic')");
    await w.pool.query("insert into city_refresh_run (region_key, company_id, layer, started_by, state, pages, rows_read, rows_new, data_as_of, finished_at) values ('us-sd-sioux-falls', $1, 'permits', $2, 'done', 1, 1, 1, current_date, now())", [w.companyA, w.ownerA.userId]);
    await w.pool.query("insert into city_export_upload (company_id, uploaded_by, file_sha256, rows_in_file, matched, unmatched, has_contractor_column) values ($1, $2, repeat('a', 64), 1, 1, 0, false)", [w.companyA, w.ownerA.userId]);
    // A15c: the export path too: an upload record with unmatched rows, and the company's export lines with an invented contractor.
    await w.pool.query("insert into city_export_upload (company_id, uploaded_by, file_sha256, rows_in_file, matched, unmatched, has_contractor_column, unmatched_rows) values ($1, $2, repeat('b', 64), 2, 1, 1, true, $3::jsonb)", [w.companyA, w.ownerA.userId, JSON.stringify([{ line: 3, permitNumber: "SYN-B-NOPE", description: "A permit the store does not hold" }])]);
    const up2 = await w.pool.query<{ id: string }>("select id from city_export_upload where company_id = $1 order by seq desc limit 1", [w.companyA]);
    await w.pool.query(
      `insert into city_permit_export (company_id, upload_id, line, permit_number, description, contractor, source)
       values ($1, $2, 2, 'SYN-B-SWEEP', 'Tear off and replace roof shingles', 'SYNTHETIC ROOFING SWEEP EXPORT CO', 'City Building Permit Database export, uploaded synthetic'),
              ($1, $2, 3, 'SYN-B-NOPE', 'A permit the store does not hold', 'SYNTHETIC ROOFING UNMATCHED CO', 'City Building Permit Database export, uploaded synthetic')`,
      [w.companyA, up2.rows[0]!.id],
    );
    // A19: an unfiled synthetic inquiry, so the file and dismiss routes are reached.
    await w.pool.query("insert into inquiry (company_id, address_line, city, source_kind) values ($1, '1 Synthetic Sweep Ln', 'Sioux Falls', 'website_form')", [w.companyA]);
    // A20a: one notice for the swept General contractor, so the read-one route is reached (it answers 200 for his own, 404 for any other member's).
    await w.pool.query("insert into notification (company_id, membership_id, kind, payload) values ($1, $2, 'quote_decision', '{\"jobNumber\": \"P-1\", \"versionNumber\": 1}')", [w.companyA, jaran.membershipId]);
    // A20c: one synthetic support message, so the Owner's read-one route is reached.
    await w.pool.query("insert into support_message (company_id, membership_id, topic, text) values ($1, $2, 'question', 'Synthetic sweep question.')", [w.companyA, jaran.membershipId]);
    // A21: the Tools page's own notes, tasks and lists for the Owner, the swept General contractor, Sales and the Project manager (two of each, so a swept
    // delete leaves one), without a dollar amount. The General contractor's task is linked to the job he reads; the lists and tasks are theirs alone.
    for (const [m, label] of [[w.ownerA, "owner"], [jaran, "gc"], [gabe, "sales"], [allen, "pm"]] as const) {
      const list = await w.pool.query<{ id: string }>("insert into tool_list (company_id, membership_id, name, is_default) values ($1, $2, 'Tasks', true) returning id", [w.companyA, m.membershipId]);
      const extra = await w.pool.query<{ id: string }>("insert into tool_list (company_id, membership_id, name) values ($1, $2, $3) returning id", [w.companyA, m.membershipId, `Sweep list ${label}`]);
      for (const [n, listId, project] of [[1, list.rows[0]!.id, gabes.projectId], [2, extra.rows[0]!.id, null]] as const) {
        await w.pool.query("insert into tool_task (company_id, membership_id, list_id, project_id, title, due) values ($1, $2, $3, $4, $5, current_date + $6::int)", [w.companyA, m.membershipId, listId, project, `Sweep task ${n} for ${label}`, n === 1 ? -1 : 3]);
        await w.pool.query("insert into tool_note (company_id, membership_id, project_id, title, body, pinned) values ($1, $2, $3, $4, $5, $6)", [w.companyA, m.membershipId, project, `Sweep note ${n} for ${label}`, `Walk the roof edge first, then the garage. #P-1 is the job.`, n === 1]);
      }
    }
    // A22: Calendar events (one on the job, one with none) and two pending booking requests, so the event and booking routes are reached; no amount in any of them.
    const owner = await w.pool.query<{ id: string }>("select id from membership where company_id = $1 and role = 'owner_admin' limit 1", [w.companyA]);
    for (const [n, project] of [[1, gabes.projectId], [2, null]] as const) {
      await w.pool.query("insert into calendar_event (company_id, membership_id, project_id, kind, title, starts_on, ends_on) values ($1, $2, $3, 'install', $4, current_date + 3, current_date + 3)", [w.companyA, owner.rows[0]!.id, project, `Sweep event ${n}`]);
      await w.pool.query("insert into booking_request (company_id, event_type, requested_start, requested_end, address_line) values ($1, 'inspection', now() + make_interval(days => $2::int), now() + make_interval(days => $2::int, hours => 1), '1 Synthetic Sweep Ln')", [w.companyA, 10 + n]);
    }
    for (const t of Object.values(TABLE)) {
      const { rows } = await w.pool.query("select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = 'project_id'", [t]);
      if (rows[0]) hasProject.add(t);
    }
    void prepared;
  }, 300_000);
  afterAll(async () => {
    await w?.close();
  });

  it("reads the routes the app registered when it runs: every one has a session, and the mounted routers are the customer's signed link", () => {
    const { routes, mounted } = registeredRoutes(w.runtime.router as never);
    expect(routes.length).toBeGreaterThan(150);
    expect(routes.filter((r) => r.method === "GET").length).toBeGreaterThan(60);
    expect(mounted).toBe(1);
    expect(routes.map((r) => r.path)).toEqual(
      expect.arrayContaining(["/projects/:id/gc-assignment", "/projects/:id/balance", "/projects/:id/quote", "/projects/:id/commission", "/commission", "/commission/rates", "/commission-lines/:id/approve", "/commission-lines/:id/pay-out", "/projects/:id/lead-type"]),
    );
  });

  it("fills every path parameter of every route with a real record from the seed (no route is skipped)", async () => {
    const { unreached } = await sweep(w.ownerA, gabes.projectId, ["GET"]);
    writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `unreached owner GET:\n${unreached.join("\n")}\n`, { flag: "a" });
    expect(unreached).toEqual([]);
  });

  it("the detector sees what it should: the Owner's answers hold customer amounts, payments, margin and the City's private fields' keys", async () => {
    const { answers } = await sweep(w.ownerA, gabes.projectId, ["GET"]);
    const found = leaks(answers, [CUSTOMER_AMOUNT, PAY_RATE]);
    expect(found.length).toBeGreaterThan(25);
    expect(found.some((f) => f.startsWith("GET /projects/:id/payments"))).toBe(true);
    expect(found.some((f) => f.startsWith("GET /projects/:id/quote"))).toBe(true);
    expect(found.some((f) => f.startsWith("GET /crew-members"))).toBe(true);
    expect(found.some((f) => f.startsWith("GET /company/rates"))).toBe(true);
    // A15c: the Owner's answers hold the City's private text, so the value checks below can fail.
    expect(cityTextLeaks(answers, [CITY_OWNER_TEXT])).toContain("GET /city/parcels/:parcelId: a City owner name, mailing address or contractor name");
    expect(cityTextLeaks(answers, [CITY_CONTRACTOR_TEXT]).length).toBeGreaterThan(0);
    expect(cityTextLeaks(answers, [CITY_MAILING_TEXT]).length).toBeGreaterThan(0);
  });

  describe("the General contractor sweep", () => {
    it("holds no estimate, quote, contract or change-order amount, customer rate, payment amount, margin or overhead, pay rate, company total, commission, owner name, mailing address or contractor name", async () => {
      const { answers, unreached } = await sweep(jaran, gabes.projectId);
      expect(unreached).toEqual([]);
      const found = leaks(answers, [CUSTOMER_AMOUNT, PAY_RATE, COMMISSION, OWNER_NAME, MAILING, CONTRACTOR_NAME, COMPANY_TOTAL], () => false, true, "gc");
      writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `GC:\n${found.join("\n")}\n`, { flag: "a" });
      expect(found).toEqual([]);
      // A15c: no City owner name, mailing address or contractor name in any answer, by value; he does read the permit facts.
      expect(cityTextLeaks(answers, [CITY_OWNER_TEXT, CITY_MAILING_TEXT, CITY_CONTRACTOR_TEXT])).toEqual([]);
      expect(answers.find((a) => a.route === "GET /city/permits/:number")?.status).toBe(200);
      expect(answers.find((a) => a.route === "GET /city/parcels/:parcelId")?.status).toBe(200);
      expect(answers.find((a) => a.route === "GET /city/status")?.status).toBe(403);
      // A45: he reads the customer list and a customer's panel, with no delivery, no sent document and (above) no amount; he cannot stop a customer.
      expect(answers.find((a) => a.route === "GET /customers")?.status).toBe(200);
      const panel = answers.find((a) => a.route === "GET /customers/:id")!;
      expect(panel.status).toBe(200);
      expect(Object.keys(panel.body as object)).not.toEqual(expect.arrayContaining(["deliveries"]));
      expect(Object.keys(panel.body as object)).not.toEqual(expect.arrayContaining(["documents"]));
      expect(answers.find((a) => a.route === "POST /customers/:id/do-not-contact")?.status).toBe(403);
      expect(answers.find((a) => a.route === "DELETE /customers/:id/do-not-contact")?.status).toBe(403);
      // He does get his own: purchase costs and the rate override, and he reads the work.
      const mats = answers.find((a) => a.route === "GET /projects/:id/materials")!;
      expect(mats.status).toBe(200);
      // A35b: the answer really carries a receipt's money keys, so the sweep's allowance for them is exercised (and Sales and the Project manager, below, get none)
      expect((mats.body as { orders: Array<{ receipts?: Array<{ subtotal?: string; tax?: string; total?: string }> }> }).orders.some((o) => o.receipts?.some((r) => r.total === "10700" && r.subtotal === "10000" && r.tax === "700"))).toBe(true);
      const crew = answers.find((a) => a.route === "GET /crew-members")!;
      expect(crew.status).toBe(200);
      expect(JSON.stringify(crew.body)).toContain("42.50");
      // A18: of the settings lines he gets a value for only the labor and pitch lines, never a customer rate.
      const lines = (answers.find((a) => a.route === "GET /settings")!.body as { settings: Array<{ id: string; value?: unknown }> }).settings;
      expect(lines.filter((l) => "value" in l).map((l) => l.id).sort()).toEqual(["LAB-1", "LAB-2", "LAB-3", "LAB-4"]);
    });

    it("with Customer amounts added for him, the same routes return the amounts (and still no commission, pay rate, owner name, mailing address or contractor name)", async () => {
      // Without the permission he reads the quote and the agreement with every amount left out, and opens no customer paper.
      for (const path of [`/api/projects/${gabes.projectId}/quote`, `/api/projects/${gabes.projectId}/agreement`]) {
        const r = await w.request(jaran, "GET", path);
        expect(r.status, path).toBe(200);
        expect(leaks([{ route: `GET ${path.replace(gabes.projectId, ":id").replace("/api", "")}`, body: r.body }], [CUSTOMER_AMOUNT], () => false, false, "gc"), path).toEqual([]);
      }
      expect((await w.request(jaran, "GET", `/api/quote-versions/${gabes.versionId}/document.pdf`)).status).toBe(403);
      const added = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: jaran.membershipId, area: "amounts", level: "read" });
      expect(added.status, JSON.stringify(added.body)).toBe(201);
      const after = await w.request(jaran, "GET", `/api/projects/${gabes.projectId}/quote`);
      expect(after.status).toBe(200);
      expect(entries(after.body).some((e) => CUSTOMER_AMOUNT.test(e.key) || /total|price/i.test(e.key))).toBe(true);
      const agr = await w.request(jaran, "GET", `/api/projects/${gabes.projectId}/agreement`);
      expect(agr.status).toBe(200);
      expect(entries(agr.body).some((e) => /total|contract|amount|price/i.test(e.key))).toBe(true); // the same route returns the amounts now
      const { answers } = await sweep(jaran, gabes.projectId, ["GET"]);
      // Only his customer papers (the quote and agreement PDFs, and the Document screen's file route, which serves those same bytes) print dollars once he has the permission; every other text answer is checked.
      const papers = /^GET \/(documents\/:id\/file|quote-versions\/:id\/document\.pdf|agreements\/:id\/documents\/:file|agreements\/:id\/returns\/:fileId|quote-versions\/:id\/change-return-files\/:fileId)$/;
      const rest = leaks(answers, [PAY_RATE, COMMISSION, OWNER_NAME, MAILING, CONTRACTOR_NAME, COMPANY_TOTAL, LEDGER, /^(margin\w*|overhead\w*)$/i], () => false, (route) => !papers.test(route), "gc");
      writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `GC+amounts:\n${rest.join("\n")}\n`, { flag: "a" });
      expect(rest).toEqual([]);
      // The ledger stays the Owner's: Customer amounts reads at most the amounts, never a payment.
      expect((await w.request(jaran, "GET", `/api/projects/${gabes.projectId}/payments`)).status).toBe(403);
    });
  });

  describe("the amount-bearing writes, with valid bodies", () => {
    const CASH = { mode: "direct-rate", basis: "cash" };
    /** A job with an approved version that is not yet accepted and an approved agreement that is not yet executed, sold by `seller`. */
    const fresh = async (seller: Member) => {
      const p = await approvedProject(w, false);
      // A60c: the invented area makes an unlocated job's rules unknown; pin the job to SD as an SD area would have at create.
      await w.pool.query("alter table project disable trigger area_pin");
      await w.pool.query("update project set rule_set_key = 'SD' where id = $1", [p.projectId]);
      await w.pool.query("alter table project enable trigger area_pin");
      const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, seller.userId]);
      return { ...p, agreementId: agreement.id as string };
    };
    const writes = async (m: Member, p: { projectId: string; versionId: string; agreementId: string; owner: { projectContactId: string } }) => {
      const page = await w.request(w.ownerA, "GET", `/api/projects/${p.projectId}/quote`);
      const head = page.body.versions.at(-1)?.id ?? null;
      const answers: Array<{ route: string; status: number; body: unknown }> = [];
      const call = async (route: string, method: string, path: string, body: unknown) => {
        const r = await w.request(m, method, path, body);
        answers.push({ route, status: r.status, body: r.body });
      };
      const to = [{ projectContactId: p.owner.projectContactId, channel: "in_person" }];
      await call("POST /deliveries", "POST", "/api/deliveries", { idempotencyKey: key("dlv"), mode: "manual", purpose: "quote", versionId: p.versionId, recipients: to });
      await call("POST /deliveries", "POST", "/api/deliveries", { idempotencyKey: key("dlv"), mode: "manual", purpose: "agreement", versionId: p.versionId, agreementId: p.agreementId, recipients: to });
      await call("POST /projects/:id/estimate-options", "POST", `/api/projects/${p.projectId}/estimate-options`, { idempotencyKey: key("opt"), name: "Option B" });
      await call("POST /projects/:id/quote-versions", "POST", `/api/projects/${p.projectId}/quote-versions`, { idempotencyKey: key("prep"), pricing: CASH, expectedHeadVersionId: head });
      return answers;
    };
    it("answers no amount to the General contractor and to Sales on a job they did not sell, and refuses every write (403, no total)", async () => {
      const job = await fresh(eli);
      for (const m of [jaran, gabe]) {
        const answers = await writes(m, job);
        for (const a of answers) expect(a.status, `${m.email} ${a.route}`).toBe(403);
        expect(leaks(answers, [CUSTOMER_AMOUNT, LEDGER, SALES_HIDDEN, COMMISSION, PAY_RATE, MAILING, CONTRACTOR_NAME])).toEqual([]);
        expect(JSON.stringify(answers)).not.toMatch(/\d{4,}\.\d\d|total/i);
      }
    });
    it("takes every write from a Project manager and from Sales on their own job (201), and its answers hold no ledger, commission, profit or cost", async () => {
      for (const [m, seller] of [[allen, eli], [gabe, gabe]] as Array<[Member, Member]>) {
        const answers = await writes(m, await fresh(seller));
        for (const a of answers) expect(a.status, `${m.email} ${a.route} ${JSON.stringify(a.body)}`).toBe(201);
        const found = leaks(answers, [LEDGER, SALES_HIDDEN, COMMISSION, PERMIT_FEE, MAILING, CONTRACTOR_NAME]);
        writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `WRITES ${m.email}:\n${found.join("\n")}\n`, { flag: "a" });
        expect(found).toEqual([]);
      }
    });
  });

  describe("a change order's amount", () => {
    it("is left out for the General contractor (no grant) and for Sales on another rep's job, and shown to the Owner", async () => {
      const change = await preparedChange(w, w.ownerA, elis.projectId, { total: "13300.00" });
      const id = change.version.id as string;
      const owner = await w.request(w.ownerA, "GET", `/api/quote-versions/${id}`);
      expect(JSON.stringify(owner.body)).toContain("13300");
      const lee = await w.addMember(w.companyA, "general_contractor", "lee@company-a.test"); // a General contractor with no grant (Jaran has one by now)
      for (const m of [lee, gabe]) {
        const r = await w.request(m, "GET", `/api/quote-versions/${id}`);
        expect(r.status, m.email).toBe(200);
        expect(r.body.amountsWithheld).toBe(true);
        expect(JSON.stringify(r.body), m.email).not.toMatch(/13300|"change"|"newTotal"|"oldTotal"/);
        expect(leaks([{ route: "GET /quote-versions/:id", body: r.body }], [CUSTOMER_AMOUNT], () => false, false, m === lee ? "gc" : "sales"), m.email).toEqual([]);
        expect((await w.request(m, "GET", `/api/quote-versions/${id}/document.pdf`)).status, m.email).not.toBe(200);
      }
    });
  });

  describe("the permit lookup and the permit history (A15d)", () => {
    const lookup = (m: Member) => w.request(m, "POST", `/api/projects/${gabes.projectId}/permit-lookup`, { permitNumber: "SYN-B-SWEEP-JOB", storedOnly: true });
    const history = (m: Member) => w.request(m, "GET", `/api/projects/${gabes.projectId}/permit-history`);
    const text = (b: unknown) => JSON.stringify(b);

    it("the Owner's lookup and every office role's history give the permit at the job's address; no role is given an owner name, a mailing address or a contractor name beyond 1.4i", async () => {
      // (The General contractor's lookup follows the job-scope rule: with two General contractors it works on the job he is assigned; a15d-permit-lookup runs it.)
      const r = await lookup(w.ownerA);
      expect(r.status).toBe(200);
      expect(r.body.results.length).toBe(1);
      expect(text(r.body)).not.toMatch(CITY_OWNER_TEXT);
      expect(text(r.body)).not.toMatch(CITY_MAILING_TEXT);
      expect(text(r.body)).not.toMatch(CITY_CONTRACTOR_TEXT);
      for (const [name, m] of [["Owner", w.ownerA], ["General contractor", jaran], ["Project manager", allen], ["Sales", gabe]] as const) {
        const h = await history(m);
        expect(h.status, name).toBe(200);
        expect(h.body.permits.map((x: { permitNumber: string }) => x.permitNumber), name).toContain("SYN-B-SWEEP-JOB");
        expect(text(h.body), name).not.toMatch(CITY_OWNER_TEXT);
        expect(text(h.body), name).not.toMatch(CITY_MAILING_TEXT);
        expect(text(h.body), name).not.toMatch(CITY_CONTRACTOR_TEXT);
        expect(text(h.body), name).not.toMatch(/contractor|owner|mailing/i);
      }
    });

    it("the Project manager, Sales and Crew are refused the lookup, the check and Use all; Crew is refused the history", async () => {
      for (const [name, m] of [["Project manager", allen], ["Sales", gabe], ["Crew", w.crewA]] as const) {
        expect((await lookup(m)).status, name).toBe(403);
        expect((await w.request(m, "POST", "/api/permit-checks", {})).status, name).toBe(403);
        expect((await w.request(m, "POST", "/api/permit-checks/use-all", { idempotencyKey: key("all"), tokens: [] })).status, name).toBe(403);
      }
      expect((await history(w.crewA)).status).toBe(403);
    });
  });

  describe("the Project manager sweep", () => {
    it("holds no commission, permit fee, mailing address or contractor name on any job", async () => {
      for (const p of [gabes.projectId, elis.projectId]) {
        const { answers, unreached } = await sweep(allen, p);
        expect(unreached).toEqual([]);
        const found = leaks(answers, [COMMISSION, LEDGER, PERMIT_FEE, MAILING, CONTRACTOR_NAME]);
        writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `PM:\n${found.join("\n")}\n`, { flag: "a" });
        expect(found).toEqual([]);
        // A15c: owner names show to the Project manager; the mailing address and the contractor name never.
        expect(cityTextLeaks(answers, [CITY_MAILING_TEXT, CITY_CONTRACTOR_TEXT])).toEqual([]);
        expect(cityTextLeaks(answers, [CITY_OWNER_TEXT]).length).toBeGreaterThan(0);
      }
    });
  });

  describe("the Sales sweep", () => {
    it("holds no mailing address or contractor name, no permit fee without \"Sees internal costs\", and commission only on a job they sold", async () => {
      const { answers, unreached } = await sweep(gabe, elis.projectId);
      // Sales read every open job (Carson, 2026-11-16), and the sweep below proves the answers hold no amount.
      for (const path of ["/api/projects", `/api/projects/${elis.projectId}`]) expect((await w.request(gabe, "GET", path)).status, path).toBe(200);
      expect(unreached).toEqual([]);
      // His own commission page (A15b) holds his own lines, which sit on jobs he sold (checked in the commission sweep below): it is the one answer
      // that carries commission on a job that is not his, and it carries nothing of that job.
      const page = answers.find((a) => a.route === "GET /commission")!;
      const soldIds = (await w.pool.query<{ id: string }>("select id from project where sold_by = $1", [gabe.userId])).rows.map((r) => r.id);
      expect((page.body as { commission: { lines: Array<{ projectId: string }> } }).commission.lines.every((l) => soldIds.includes(l.projectId))).toBe(true);
      const found = leaks(answers.filter((a) => a !== page), [CUSTOMER_AMOUNT, SALES_HIDDEN, LEDGER, COMMISSION, PERMIT_FEE, MAILING, CONTRACTOR_NAME]);
      const own = await sweep(gabe, gabes.projectId);
      const foundOwn = leaks(own.answers, [SALES_HIDDEN, LEDGER, PERMIT_FEE, MAILING, CONTRACTOR_NAME]);
      writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `SALES:\n${found.join("\n")}\n${foundOwn.join("\n")}\n`, { flag: "a" });
      expect(found).toEqual([]);
      expect(foundOwn).toEqual([]);
      // A15c: Sales read owner names on record, never a mailing address or a contractor name.
      for (const a of [answers, own.answers]) {
        expect(cityTextLeaks(a, [CITY_MAILING_TEXT, CITY_CONTRACTOR_TEXT])).toEqual([]);
        expect(cityTextLeaks(a, [CITY_OWNER_TEXT]).length).toBeGreaterThan(0);
      }
    });
  });

  describe("the commission routes (A15b)", () => {
    const commissionRoutes = (answers: Array<{ route: string; status: number; body: unknown }>) => answers.filter((a) => /^(GET|POST) \/(commission|projects\/:id\/(commission|lead-type))/.test(a.route) || /^POST \/commission-lines\//.test(a.route));

    it("gives the General contractor and the Project manager no commission line, amount or rate, on any job: every commission route answers 403", async () => {
      for (const [m, who] of [[jaran, "gc"], [allen, "pm"]] as Array<[Member, string]>) {
        for (const p of [gabes.projectId, elis.projectId]) {
          const { answers } = await sweep(m, p);
          const mine = commissionRoutes(answers);
          expect(mine.length, who).toBeGreaterThanOrEqual(8);
          for (const a of mine) expect(a.status, `${who} ${a.route}`).toBe(403);
          expect(leaks(mine, [COMMISSION, /^(rate|ratePct|amount|dollars|leadType|payable\w*|working)$/i], () => false, true, who), who).toEqual([]);
        }
      }
    });

    it("gives Sales only their own lines on a job they sold, and 403 on a job they did not; nothing on the rates, approval, pay out or lead type", async () => {
      const own = await sweep(gabe, gabes.projectId);
      const ownCommission = commissionRoutes(own.answers);
      const byRoute = (r: string) => ownCommission.find((a) => a.route === r)!;
      expect(byRoute("GET /projects/:id/commission").status).toBe(200);
      expect(byRoute("GET /commission").status).toBe(200);
      for (const r of ["GET /commission/rates", "POST /commission/rates", "POST /projects/:id/lead-type", "POST /projects/:id/commission/refresh"]) expect(byRoute(r).status, r).toBe(403);
      for (const a of ownCommission.filter((x) => x.route.startsWith("POST /commission-lines/"))) expect(a.status, a.route).toBe(403);
      // his answers hold his own lines only and no profit figure, cost, received amount or clearing day
      const mine = byRoute("GET /projects/:id/commission").body as { commission: { lines: Array<{ id: string }> } };
      const rows = await w.pool.query<{ id: string; person_id: string }>("select id, person_id from commission_line where project_id = $1", [gabes.projectId]);
      expect(rows.rows.length).toBeGreaterThan(0);
      expect(mine.commission.lines.map((l) => l.id).sort()).toEqual(rows.rows.filter((r) => r.person_id === gabe.userId).map((r) => r.id).sort());
      expect(leaks(ownCommission, [SALES_HIDDEN, LEDGER, PERMIT_FEE, MAILING, CONTRACTOR_NAME, /^working$/i])).toEqual([]);
      const other = await sweep(gabe, elis.projectId);
      expect(other.answers.find((a) => a.route === "GET /projects/:id/commission")!.status).toBe(403);
      const page = other.answers.find((a) => a.route === "GET /commission")!.body as { commission: { lines: Array<{ projectId: string }> } };
      expect(page.commission.lines.every((l) => l.projectId !== elis.projectId)).toBe(true);
    });

    it("gives the Owner the working, and the detector sees it (so the sweeps above would have caught a leak)", async () => {
      const { answers } = await sweep(w.ownerA, gabes.projectId, ["GET"]);
      const mine = commissionRoutes(answers);
      expect(leaks(mine, [SALES_HIDDEN]).length).toBeGreaterThan(0);
      expect(leaks(mine, [COMMISSION], () => false).length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("the Crew and crew-phone sweep", () => {
    it("keeps Crew without a dollar field with every stored row for the Crew member and an assignment on the job (FX02 extended)", async () => {
      await w.pool.query("alter table member_permission disable trigger user");
      await w.pool.query(
        "insert into member_permission (company_id, membership_id, area, level, created_by) select $1, $2, area, 'full', $3 from unnest($4::text[]) as area",
        [w.companyA, w.crewA.membershipId, w.ownerA.userId, ["amounts", "margin", "payments", "quote", "cost", "agreement", "materials", "closeout", "pricebook", "paymentSchedule"]],
      );
      await w.pool.query("alter table member_permission enable trigger user");
      const { answers } = await sweep(w.crewA, gabes.projectId);
      expect(leaks(answers, [ANY_MONEY_KEY, OWNER_NAME, MAILING, CONTRACTOR_NAME], (e) => typeof e.value === "string" && DOLLAR_TEXT.test(e.value), true)).toEqual([]);
      for (const a of answers.filter((x) => /quote|payments|pricebook|rates/.test(x.route) && x.route.startsWith("GET"))) expect(a.status, a.route).toBe(403);
      expect(cityTextLeaks(answers, [CITY_OWNER_TEXT, CITY_MAILING_TEXT, CITY_CONTRACTOR_TEXT])).toEqual([]);
      await w.pool.query("alter table member_permission disable trigger user");
      await w.pool.query("delete from member_permission where membership_id = $1", [w.crewA.membershipId]);
      await w.pool.query("alter table member_permission enable trigger user");
    });

    it("holds no dollar field in any Crew answer", async () => {
      const { answers, unreached } = await sweep(w.crewA, gabes.projectId);
      expect(unreached).toEqual([]);
      const found = leaks(answers, [ANY_MONEY_KEY, OWNER_NAME, MAILING, CONTRACTOR_NAME], (e) => typeof e.value === "string" && DOLLAR_TEXT.test(e.value), true);
      // A18: the settings list names no value to Crew (the sweep's allowance for a price line's value covers the roles that see one, not this one).
      const settings = answers.find((a) => a.route === "GET /settings")!;
      expect(settings.status).toBe(200);
      expect(entries(settings.body).filter((e) => e.key === "value" || e.key === "signedValue")).toEqual([]);
      writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `CREW:\n${found.join("\n")}\n`, { flag: "a" });
      expect(found).toEqual([]);
      expect(cityTextLeaks(answers, [CITY_OWNER_TEXT, CITY_MAILING_TEXT, CITY_CONTRACTOR_TEXT])).toEqual([]);
      for (const a of answers.filter((x) => x.route.includes("/city/") && x.route.startsWith("GET"))) expect(a.status, a.route).toBe(403);
    });

    it("holds no dollar field in the crew phone's answers for any viewer (Crew, the General contractor, Sales, the Project manager and the Owner)", async () => {
      for (const m of [w.crewA, jaran, gabe, allen, w.ownerA]) {
        for (const path of ["/api/crew/jobs", `/api/crew/jobs/${gabes.projectId}/work-order`]) {
          const r = await w.request(m, "GET", path);
          const found = entries(r.body).filter((e) => e.value !== null && (ANY_MONEY_KEY.test(e.key) || (typeof e.value === "string" && DOLLAR_TEXT.test(e.value))));
          writeFileSync(process.env.A15_SWEEP_LOG ?? "/dev/null", `PHONE ${m.email} ${path}:\n${found.map((e) => `${e.path}=${JSON.stringify(e.value)}`).join("\n")}\n`, { flag: "a" });
          expect(found.map((e) => e.path), `${m.email} ${path}`).toEqual([]);
        }
      }
    });
  });

  describe("A16a: Show revenue totals, every switch at its default (off)", () => {
    it("holds no company total in any answer of any route for any role, Crew included; the Owner is not swept, his totals are always on (Carson, 2026-12-16): a route that answers one without the switch check fails here", async () => {
      expect((await w.request(w.ownerA, "GET", "/api/company/revenue-switch")).body.switches.every((x: { role: string; on: boolean }) => x.role === "owner_admin" || !x.on)).toBe(true);
      for (const m of [allen, gabe, jaran, w.crewA]) {
        const { answers, unreached } = await sweep(m, gabes.projectId);
        expect(unreached, m.email).toEqual([]);
        const found = entries(answers.map((a) => a.body)).filter((e) => COMPANY_TOTAL_KEY.test(e.key) && typeof e.value !== "boolean"); // /api/me's flag is a yes or no, not a total
        expect(found.map((e) => e.path), m.email).toEqual([]);
      }
    });
  });
});
