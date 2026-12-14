// The customer panel (A45): the `cp` object and the popup keys the generated _panels/PanelCustomer.tsx and PanelCustomerPopups.tsx read, built from
// what GET /customers/:id answers for the viewer (server/customers.ts). A pure builder: no request, no hook, no DOM, no clock. The sample build
// keeps drawing the design's own logic (once app/ui/legacy/TeamHub-Customers.logic.ts, now the sample board's app/sample/teamhub-customers-design.ts, cpVals); key names and item shapes follow it (copied here, not
// imported), and tests/unit/customers-parity.test.ts keeps the two from drifting.
//
// What the panel shows is what the server returned for this viewer and nothing else. Consent that is null stays "Unknown" (invariant 6); a
// failed read never draws as empty (the panel is not shown until the read is ready; the page draws its own loading and failed lines).
//
// Deviation from the ticket, recorded: cp.talk is the design's own meaning (true for everyone but the General contractor; ro is its opposite),
// because the markup draws "Documents sent" only under talk. With talk on, the markup also draws parts with no live meaning (call and video
// buttons, the message log, the composer, Files, Link project or customer); CUSTOMERS_UNDRAWN_TALK hides them by their place.
import { initials, type Viewer } from "../../../lib/viewer";
import type { Bag } from "../../../ui/runtime";

/** The channels a do-not-contact request names (server/customers.ts CHANNELS). */
export const CHANNELS = ["call", "text", "email"] as const;
export type Channel = (typeof CHANNELS)[number];

/** What each read is: arrived, still loading, or failed. A failed read is never "none" (invariant 6). */
export type LoadState = "loading" | "ready" | "unavailable";

/** A job as the server's jobView gives it (server/customers.ts). */
export interface CustomerJob {
  projectId: string;
  jobNumber: string;
  status: string;
  workType: string;
  role: string;
  address: string | null;
  unit: string | null;
  city: string | null;
}

/** One channel in the panel's do-not-contact view (suppressionView): suppressed by any signal, what the customer gave, and the stop when there is one. */
export interface DncChannelView {
  suppressed?: boolean;
  reason?: string | null;
  /** What the customer gave: true, false, or null when nothing is recorded. */
  consented?: boolean | null;
  stopped?: { at: string; by: string } | null;
}

export interface ContactPointRecord {
  id: string;
  contactId: string;
  kind: string;
  contact: string;
  consent: { call: boolean; text: boolean; email: boolean };
}

export interface DeliveryRecord {
  id: string;
  projectId: string;
  purpose: string;
  channel: string;
  status: string;
  suppressedReason: string | null;
  createdAt: string;
  sentAt: string | null;
}

/** GET /customers/:id. `deliveries` is absent for the General contractor (the key is not there, not empty). */
export interface CustomerDetail {
  id: string;
  name: string;
  revision: number;
  contactPoints: ContactPointRecord[];
  mergedContactIds: string[];
  doNotContact: { optedOut: boolean; call?: DncChannelView; text?: DncChannelView; email?: DncChannelView };
  jobs: CustomerJob[];
  deliveries?: DeliveryRecord[];
}

/** A row of GET /customers. Its doNotContact is the list's: a flag per channel. */
export interface CustomerRow {
  id: string;
  name: string;
  revision: number;
  jobs: CustomerJob[];
  doNotContact: { call: boolean; text: boolean; email: boolean; optedOut: boolean };
}

/** What the person has done in the panel, kept by the page between renders. */
export interface PanelUi {
  /** The Show details toggle; absent: on (the design's default). */
  details?: boolean;
  /** The popup open: only the merge picker is live. */
  pop?: string | null;
  /** The customer picked in the merge picker. */
  pickId?: string | null;
  mergeErr?: string;
}

/** The callbacks the page supplies. Any left out does nothing. */
export interface PanelActions {
  retry?(): void;
  toggleDetails?(): void;
  /** The Do not contact button, when nothing is stopped: record a stop on these channels (every one not yet stopped). */
  stop?(channels: Channel[]): void;
  /** The Do not contact button, when a stop stands: clear it on these channels (every stopped one). Owner/Admin only. */
  clear?(channels: Channel[]): void;
  mergeOpen?(e?: unknown): void;
  mergePick?(id: string): void;
  /** The picker's confirm button: merge with the picked customer. Which of the two survives is the page's choice. */
  merge?(pickedId: string): void;
  /** The picker's confirm with nobody picked. */
  mergeNeedsPick?(): void;
}

export interface PanelInput {
  viewer: Viewer;
  state: LoadState;
  detail: CustomerDetail | null;
  /** The customer list, for the merge picker. */
  customers?: readonly CustomerRow[];
  /** What the list read is (absent: ready). Only a ready list can say "no other customer"; a loading or failed one is never "none". */
  customersState?: LoadState;
  ui?: PanelUi;
  actions?: PanelActions;
  /** The IANA zone of the company, for the days shown. Missing or unreadable: America/Chicago. */
  timeZone?: string;
}

const NEUTRAL = "#8A97A6";
const noop = () => {};
const DEFAULT_ZONE = "America/Chicago";
const validZone = (z: string | undefined) => {
  try {
    if (!z) return DEFAULT_ZONE;
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return DEFAULT_ZONE;
  }
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The day of an instant in the company's zone, as "Dec 9, 2026"; "" for an unreadable instant. */
export function dayText(iso: string | null | undefined, zone?: string): string {
  const at = new Date(iso ?? "");
  if (Number.isNaN(at.getTime())) return "";
  const p = new Map(new Intl.DateTimeFormat("en-CA", { timeZone: validZone(zone), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  return MONTHS[Number(p.get("month")) - 1] + " " + Number(p.get("day")) + ", " + p.get("year");
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** A job's step word: its status as the server gives it ("open" reads "Open"). */
export const statusWord = (status: string) => cap(status.replace(/_/g, " "));

/** "12 Example St Apt 2, Sioux Falls", or "no address yet" when the property has none. */
export function addressLine(j: Pick<CustomerJob, "address" | "unit" | "city"> | undefined): string {
  if (!j?.address) return "no address yet";
  return j.address + (j.unit ? " " + j.unit : "") + (j.city ? ", " + j.city : "");
}

/** A job's chip: "P-1 · Open". */
export const jobLabel = (j: CustomerJob) => j.jobNumber + " · " + statusWord(j.status);

/** Where a job opens. */
export const jobHref = (projectId: string) => "/projects/" + projectId;

/** The delivery purposes that name a document, and the words for them (server/deliveries.ts DeliveryPurpose). A reminder is not a document. */
export const DOCUMENT_PURPOSES: Record<string, string> = {
  quote: "Quote",
  agreement: "Agreement",
  executed_copy: "Executed copy",
  cancellation_notice: "Notice of cancellation",
  change_order: "Change order",
  completion_certificate: "Completion certificate",
  warranty: "Warranty",
  invoice: "Invoice",
  receipt: "Receipt",
};
const CHANNEL_WORD: Record<string, string> = { sms_carson_phone: "By text", email_carson_mailbox: "By email", in_person: "On paper, in person" };
const STATUS_WORD: Record<string, string> = { draft: "Draft", queued: "Queued", handed: "Handed", sent: "Sent", failed: "Failed", suppressed: "Stopped" };

/** The channel's view in the panel's do-not-contact object; an absent one reads as "nothing recorded". */
const viewOf = (d: CustomerDetail, ch: Channel): DncChannelView => d.doNotContact[ch] ?? {};

/** Channels with a recorded stop. */
export const stoppedChannels = (d: CustomerDetail): Channel[] => CHANNELS.filter((ch) => !!viewOf(d, ch).stopped);

/** The seat decides what the panel draws; the server decides what it returns. */
const talkOf = (v: Viewer) => v.seat !== "gc";

/**
 * Parts the markup draws under cp.talk that have no live meaning (single user, calls and texts off in A45), found by their place in the
 * pinned markup and never by their label or text (the word walk rewrites both). They hold for a viewer with talk on (every role but the General
 * contractor): for him the same positions hold other things (the Show details button, Contact preferences). The call and video buttons are the first two of
 * the header's icons; the message log and the composer follow the header; in the details, the fifth section is Files and the Link button is the
 * last thing in the fourth. tests/unit/customers-values.test.ts checks each against the pinned markup.
 */
export const CUSTOMERS_UNDRAWN_TALK = [
  ".cp-thread .th-icons > .th-ib:nth-child(1)",
  ".cp-thread .th-icons > .th-ib:nth-child(2)",
  ".cp-thread > .th-msgs",
  ".cp-thread > .th-comp",
  ".cp-det > .th-sec:nth-child(4) > .th-bi",
  ".cp-det > .th-sec:nth-child(5)",
] as const;

/** Parts that hold in every state: the panel's "Team on this customer" (no team source) and, for the General contractor, the line that names the design's sample people. */
export const CUSTOMERS_UNDRAWN_PANEL = [".cp-det > .th-sec:nth-child(3)", ".cp-thread > .cp-ro"] as const;

/** Words the code makes itself where the markup holds record text: the page marks a node as the record's own (data-sh-nw) only when it is not one of these. */
export const FALLBACK_WORDS = ["not on file", "no address yet", "no job yet"] as const;
/** The picker's lines when the list is not there (words rows: app.customers-*). */
export const LIST_DOWN_LINE = "Customers can't be shown right now.";
export const LIST_LOADING_LINE = "Reading the customers…";

const consentWord = (c: boolean | null | undefined) => (c === true ? "Yes" : c === false ? "No" : "Unknown");

/** The inert popup keys (calls, files, links, teammates): none of those popups opens, the markup still reads their keys. */
function inertPopups(): Bag {
  return {
    cpCallName: "", cpCallPhone: "", cpCallTel: "", cpCallVideo: false, cpCallVoice: false, cpCallTitle: "", cpCallGo: noop,
    cpFileName: "", cpFileMeta: "", cpFileIsPdf: false, cpFileIsPhoto: false, cpFileDoc: false, cpFileDocHref: "", cpFileDown: noop,
    cpLinkQ: "", cpLinkIn: noop, cpLinkItems: [], cpLinkNone: false,
    cpAddPeople: [], cpAddDone: noop, cpAddTitle: "",
  };
}

/** The cp object and the popup keys; spread into the page's bag. */
export function panelValues(input: PanelInput): Bag {
  const { viewer, detail, state } = input;
  const ui = input.ui ?? {};
  const act = input.actions ?? {};
  const zone = validZone(input.timeZone ?? viewer.timeZone);
  const talk = talkOf(viewer);
  const canStop = talk;
  const canClear = viewer.seat === "owner";
  const listState: LoadState = input.customersState ?? "ready";
  // Merge needs the list to pick from: while it is loading or failed, Merge is not offered (the page says why, with Try again).
  const canMerge = viewer.seat === "owner" && listState === "ready";
  const d = detail;
  const ready = state === "ready" && !!d;

  const first = d?.jobs[0];
  const stopped = d ? stoppedChannels(d) : [];
  const optedOut = !!d?.doNotContact.optedOut;
  const anyStopped = stopped.length > 0;
  const firstName = (d?.name ?? "").split(/\s+/)[0] ?? "";

  // ---- the details: contact points, as the viewer's role was given them
  const points = d?.contactPoints ?? [];
  const valuesOf = (kind: string) => points.filter((p) => p.kind === kind).map((p) => p.contact);
  const phones = valuesOf("phone");
  const emails = valuesOf("email");
  const facts = [
    { k: "Phone", v: phones.length ? phones.join(", ") : "not on file", parts: phones.length ? [phones.join(", ")] : ["not on file"] },
    { k: "Email", v: emails.length ? emails.join(", ") : "not on file", parts: emails.length ? emails.join(", ").split(/(?=[@.])/) : ["not on file"] },
    { k: "Address", v: addressLine(first), parts: [addressLine(first)] },
  ];

  // ---- Contact preferences: what the customer gave (null: unknown) and any stop, apart (server/customers.ts suppressionView)
  const pref = (label: string, ch: Channel) => {
    const v = d ? viewOf(d, ch) : {};
    const stop = v.stopped ?? null;
    const consent = v.consented;
    const consentText = consent === true ? "yes" : consent === false ? "no" : "unknown";
    if (stop) return { label, value: "Stopped", meta: "Stop recorded " + dayText(stop.at, zone) + ". Consent on file: " + consentText + ".", cls: "cp-pv is-no" };
    return { label, value: consentWord(consent), meta: consent === null || consent === undefined ? "not asked yet" : "", cls: consent === true ? "cp-pv is-yes" : consent === false ? "cp-pv is-no" : "cp-pv is-unk" };
  };
  const prefs = [pref("May call", "call"), pref("May text", "text"), pref("May email", "email")];

  // ---- the Do not contact button: one button, and it says which channels it sends
  const pressNow = anyStopped;
  const dncAct = ready && canStop && !optedOut && (anyStopped ? canClear : true);
  const dncToggle = () => {
    // A recorded opt-out is a record and is not cleared here (the server says 409); the button is not drawn, and a stray press does nothing.
    if (!d || optedOut) return;
    if (anyStopped) act.clear?.(stoppedChannels(d));
    else act.stop?.(CHANNELS.filter((ch) => !viewOf(d, ch).stopped));
  };

  // ---- Documents sent: the delivery log's rows whose purpose names a document
  const docs = (d?.deliveries ?? [])
    .filter((x) => x.purpose in DOCUMENT_PURPOSES)
    .map((x) => {
      const job = d!.jobs.find((j) => j.projectId === x.projectId);
      const why = x.suppressedReason ? "Reason: " + x.suppressedReason.replace(/_/g, " ") : "";
      return {
        label: DOCUMENT_PURPOSES[x.purpose] + (job ? ", " + job.jobNumber : ""),
        channel: CHANNEL_WORD[x.channel] ?? "",
        note: x.sentAt ? "Sent " + dayText(x.sentAt, zone) : "Made " + dayText(x.createdAt, zone),
        status: STATUS_WORD[x.status] ?? cap(x.status),
        pill: "kit-pill is-" + (STATUS_WORD[x.status] ?? x.status).toLowerCase().replace(/\s+/g, "-"),
        why, hasWhy: !!why,
      };
    });
  const haveLog = talk && Array.isArray(d?.deliveries);

  const links = (d?.jobs ?? []).map((j) => ({ sw: "background:" + NEUTRAL, title: j.jobNumber + " · " + addressLine(j), sub: "Project · " + statusWord(j.status), href: jobHref(j.projectId) }));

  const jobsWord = !d ? "" : d.jobs.length === 1 ? "1 job" : d.jobs.length + " jobs";
  const cp: Bag = {
    show: ready, id: d?.id ?? "", name: d?.name ?? "", full: d?.name ?? "", ini: initials(d?.name ?? ""),
    sub: d ? "Customer · " + jobsWord : "",
    job: first ? jobLabel(first) : "", sw: "background:" + NEUTRAL, jobHref: first ? jobHref(first.projectId) : undefined, jobAria: first ? "Open " + jobLabel(first) : "",
    // Calls and texts are off: no call, no video, no Add teammate (single user), nothing that dials.
    canCall: false, noCall: false, callWhy: "", callAria: "", videoAria: "", call: noop, video: noop,
    talk, ro: !talk, canTeam: false, add: noop,
    dnc: optedOut, dncLine: "Customer opted out. Nothing is sent to " + firstName + ".",
    msgs: [], ready: false, first: false, emptyLine: "", loading: state === "loading", unavailable: state === "unavailable", retry: act.retry ?? noop,
    // The composer is hidden by its place; its keys are inert so the controlled textarea has a handler.
    drafts: [], hasDrafts: false, comp: { id: "cp-msg-cust", modes: [], text: "", onText: noop, key: noop, ph: "", recLabel: "", send: noop, sendOff: true, sendLabel: "" }, offLine: false,
    dSub: d ? "Customer · " + addressLine(first) : "",
    facts, people: [], links, link: noop, files: [], hasFiles: false, noFiles: false,
    prefs, prefWhen: "", hasPrefWhen: false, erec: "A stop never changes the consent on file.", sam: "", hasSam: false,
    dncAct, dncOn: pressNow ? "true" : "false", dncLabel: pressNow ? "Do not contact is on" : "Do not contact", dncToggle,
    docs, hasDocs: haveLog && docs.length > 0, noDocs: haveLog && docs.length === 0, seeHref: "", canSee: false, seeLabel: "",
    canMerge: ready && canMerge, merge: (e?: unknown) => act.mergeOpen?.(e),
    details: ui.details !== false, detailsOn: ui.details !== false ? "true" : "false", detailsToggle: () => act.toggleDetails?.(),
  };

  // ---- the merge picker, on the design's CP-PICK dialog (one choice; its fixed button word is the markup's)
  const others = (listState === "ready" ? input.customers ?? [] : []).filter((c) => c.id !== d?.id);
  const picked = ui.pickId ?? null;
  const items = others.map((c) => ({
    name: c.name, meta: c.jobs[0] ? jobLabel(c.jobs[0]) + " · " + addressLine(c.jobs[0]) : "no job yet",
    on: c.id === picked ? "true" : "false", pick: () => act.mergePick?.(c.id),
  }));
  return {
    cp, ...inertPopups(),
    cpPickTitle: "Merge with another customer", cpPickItems: items, cpPickNone: !items.length, cpPickAny: items.length > 0,
    // The none line is for a list that arrived with nobody else in it; a list that is loading or failed says so (invariant 6).
    cpPickNoneLine: listState === "ready" ? "No other customer to merge with." : listState === "loading" ? LIST_LOADING_LINE : LIST_DOWN_LINE,
    cpPickErr: ui.mergeErr ?? "", cpPickHasErr: !!ui.mergeErr,
    cpPickUse: () => { if (picked) act.merge?.(picked); else act.mergeNeedsPick?.(); },
    cuPanelState: state, cuPanelRetry: act.retry ?? noop,
  };
}
