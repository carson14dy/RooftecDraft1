// The canvass phone (A42c T3): the values the generated Canvass-Phone board reads (app/ui/generated/Canvass-Phone.tsx), built from what the phone holds:
// the stored doors answer (app/lib/canvass-store.ts), the outbox and held items, the last read of GET /api/canvass/phone and, online only, the one door's
// record (history, Do-not-knock reason). The key table is docs/tasks/A42c-phone-keys.md. A pure builder: no request, no hook, no DOM, no clock of its own
// (the page passes `now`, read after mount). It never imports app/ui/legacy or draft/.
//
// What is never here: an owner name, a mailing address, a contractor, a phone or an email. The only City field is the parcel's site address, which the
// server sends to the roles that may see it in the drawer. Unknown is never zero or blank: it reads "unknown".
// Every sentence goes through `S(text, ...values)`: one row in public/words/en.json and es.json (a literal, so the tests can find it).
// pgBackIn, pgBackSave, pgMapSt, pgMapAv and pgMapStL are not drawn (no come-back date on the server, no street geometry on the phone).
import { CANVASS_RESULTS, CANVASS_STATUS_WORDS, DNK_REASONS, directionsLinks, type CanvassStatus } from "@rooftec/domain";

import type { HeldItem, OutboxItem, StoredDoor, StoredDoors } from "../../../lib/canvass-store";
import { initials } from "../../../lib/viewer";
import type { Bag } from "../../../ui/runtime";
import { shortId, whenWords } from "../../shared/building-drawer";
import { zoneName } from "../values";
import type { BuildingCanvassBody, DnkReason } from "../types";

const UNKNOWN = "unknown";
const DEFAULT_ZONE = "America/Chicago";
const AVATAR = "background:#E7EEF7;color:#1F3A5F";
/** At most this many Do-not-knock points are drawn on the map strip. */
const DNK_DOTS = 300;

const S = (text: string, ...values: Array<string | number>): string => text.replace(/\{(\d)\}/g, (_m, i: string) => String(values[Number(i) - 1] ?? UNKNOWN));
const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

export const PHONE_ORDER: readonly string[] = CANVASS_RESULTS.map((r) => r.key);
const index = (status: string | null): number => Math.max(0, PHONE_ORDER.indexOf(status ?? "not_visited"));
const statusWords = (status: string | null): string => CANVASS_STATUS_WORDS[(status ?? "not_visited") as CanvassStatus] ?? UNKNOWN;

export type ReadState = "loading" | "ok" | "denied" | "signin" | "unavailable";
export type SyncWord = "" | "phone" | "sending" | "sent" | "held";

/** One door as the walk shows it: the stored door with this phone's queued result laid over. */
export interface PhoneDoor {
  id: string;
  lat: number;
  lng: number;
  address: string | null;
  /** The latest result: a queued one over the stored one; null when none (Not visited). */
  status: string | null;
  dnk: boolean;
  sync: SyncWord;
  /** When the result was recorded: the live answer's time, or the queued result's phone time; null when the phone does not know. */
  at: string | null;
  held: HeldItem | null;
  /** The reason of a Do not knock queued on this phone. */
  queuedReason: DnkReason | null;
}

/** Gates 3: Not visited over a recorded door is allowed after this warning; the second tap is the Acknowledge. */
export const NOT_VISITED_WARNING = "Not visited is for a door with no result yet. This door already has one, and this replaces it. Tap Not visited again to Acknowledge.";

/** Gates 3: Do not knock with no reason chosen is allowed after this warning; pressing the button again is the Acknowledge. */
export const DNK_NO_REASON_WARNING = "Do not knock is recorded with a reason (Sign posted, or Asked not to return) and none was chosen. It will show as reason not recorded. Press Mark do not knock again to Acknowledge.";

export interface PhoneActions {
  toggleBan(): void;
  tryAgain(): void;
  openProfile(e?: unknown): void;
  openHelp(e?: unknown): void;
  pick(id: string): void;
  prev(): void;
  next(): void;
  record(id: string, status: string): void;
  openDnk(id: string): void;
  setNote(text: string): void;
  saveNote(id: string): void;
  directions(links: { apple: string; google: string }): void;
  leadNow(id: string): void;
  askNo(): void;
  askYes(id: string): void;
}

export interface PhoneInput {
  /** False in the server's render and the first client render: no person, no clock, no store. */
  mounted: boolean;
  stored: StoredDoors | null;
  read: ReadState;
  online: boolean;
  /** False when the phone's storage could not be opened: nothing can be saved on it. */
  storeOpen: boolean;
  outbox: readonly OutboxItem[];
  held: readonly HeldItem[];
  /** Buildings whose result was sent in this session, with the result: shown as "Sent" until the next read replaces the status. */
  sent: Readonly<Record<string, string>>;
  /** The live answer's status times, in memory only (the store keeps none). */
  liveAt: Readonly<Record<string, string | null>> | null;
  sending: boolean;
  needsSignIn: boolean;
  banOpen: boolean;
  selectedId: string | null;
  /** The open door's record, read online: its history and Do-not-knock reason. Never stored. */
  detail: { id: string; state: "loading" | "ok" | "unavailable"; body: BuildingCanvassBody | null } | null;
  note: string;
  noteErr: string;
  /** Buildings that took an Inspection booked in this session and have not been handed on. */
  leadOffer: ReadonlySet<string>;
  askId: string | null;
  /** The door whose Not visited warning is showing (Gates 3): a second tap on Not visited is the Acknowledge. */
  nvAsk?: string | null;
  now: Date | null;
  act: PhoneActions;
}

// ---------- days, times and the zone ----------

const validZone = (z: string | undefined | null): string => {
  try {
    if (!z) return DEFAULT_ZONE;
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return DEFAULT_ZONE;
  }
};
const dayIn = (d: Date, zone: string): string => {
  const p = new Map(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.get("year")}-${p.get("month")}-${p.get("day")}`;
};
const clock = (d: Date, zone: string): string => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }).format(d).replace(" AM", " am").replace(" PM", " pm");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthDay = (iso: string | null | undefined): string => {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return m && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? `${MONTHS[Number(m[1]) - 1]} ${Number(m[2])}` : UNKNOWN;
};

/** "Do-not-knock list last updated 2:14 pm." in the company's zone (the day too when it is not today); "…: unknown." with no stored time or no clock yet. */
export function dnkAgeLine(asOf: string | null | undefined, zone: string | undefined, now: Date | null): string {
  const t = asOf ? new Date(asOf) : null;
  if (!t || Number.isNaN(t.getTime()) || !now) return S("Do-not-knock list last updated: unknown.");
  const z = validZone(zone);
  const text = dayIn(t, z) === dayIn(now, z) ? clock(t, z) : whenWords(asOf, z).replace(/ AM$/, " am").replace(/ PM$/, " pm");
  return S("Do-not-knock list last updated {1}.", text);
}

/** The licence line and whether it is on file: from the stored answer, the phone's own day deciding an end date that has passed. */
export function licenceLine(lic: StoredDoors["licence"] | null, zone: string | undefined, now: Date | null): { text: string; cls: string; onFile: boolean | null } {
  if (!lic) return { text: S("Peddler license: unknown"), cls: "pg-lic", onFile: null };
  const ended = lic.onFile && lic.expiresOn !== null && now !== null && lic.expiresOn < dayIn(now, validZone(zone));
  if (!lic.onFile) return { text: S("No peddler license on file"), cls: "pg-lic is-none", onFile: false };
  if (ended) return { text: S("Peddler license ended {1}", monthDay(lic.expiresOn)), cls: "pg-lic is-none", onFile: false };
  return { text: lic.expiresOn ? S("License on file through {1}", monthDay(lic.expiresOn)) : S("License on file"), cls: "pg-lic", onFile: true };
}

// ---------- the doors ----------

const streetOf = (address: string | null): string | null => {
  const s = (address ?? "").replace(/^\s*\d[\dA-Za-z-]*\s+/, "").trim();
  return s === "" ? null : s;
};

const latestBy = <T extends { buildingId: string }>(items: readonly T[], id: string, order: (a: T, b: T) => number): T | null =>
  items.filter((i) => i.buildingId === id).sort(order).at(-1) ?? null;

/** The stored doors with this phone's queued results laid over. `outbox` and `held` are the signed-in member's only. */
export function phoneDoors(stored: StoredDoors | null, outbox: readonly OutboxItem[], held: readonly HeldItem[], sent: Readonly<Record<string, string>>, sending: boolean, liveAt: Readonly<Record<string, string | null>> | null): PhoneDoor[] {
  if (!stored) return [];
  const dnkIds = new Set(stored.dnk.ids);
  return stored.doors.map((d: StoredDoor): PhoneDoor => {
    const q = latestBy(outbox, d.id, (a, b) => a.seq - b.seq);
    const h = latestBy(held, d.id, (a, b) => Date.parse(a.heldAt) - Date.parse(b.heldAt));
    const queuedDnk = outbox.some((i) => i.buildingId === d.id && i.dnk);
    let reason: DnkReason | null = null;
    if (queuedDnk) {
      try {
        const r = JSON.parse(outbox.find((i) => i.buildingId === d.id && i.dnk)!.body) as { dnkReason?: string };
        reason = DNK_REASONS.find((x) => x.key === r.dnkReason)?.key ?? null;
      } catch {
        reason = null;
      }
    }
    const heldNewer = h !== null && (q === null || Date.parse(h.heldAt) >= Date.parse(q.queuedAt));
    const status = q ? q.status : sent[d.id] ?? d.status;
    const sync: SyncWord = q ? (sending ? "sending" : "phone") : heldNewer ? "held" : sent[d.id] ? "sent" : "";
    return {
      id: d.id, lat: d.lat, lng: d.lng, address: d.address, status,
      dnk: d.dnk || dnkIds.has(d.id) || queuedDnk || status === "do_not_knock",
      sync, at: q ? q.queuedAt : liveAt ? liveAt[d.id] ?? null : null, held: heldNewer ? h : null, queuedReason: reason,
    };
  });
}

/** The next door: the first one after `from` that is not Do not knock; null at the end. A struck door is skipped. */
export function nextDoorId(doors: readonly PhoneDoor[], from: string | null): string | null {
  const k = doors.findIndex((d) => d.id === from);
  for (let i = k + 1; i < doors.length; i++) if (!doors[i]!.dnk) return doors[i]!.id;
  return null;
}

/** The "Next door" tag: the first door after the open one that has no result and is not struck. */
function tagNext(doors: readonly PhoneDoor[], from: string | null): string | null {
  const k = doors.findIndex((d) => d.id === from);
  for (let i = k + 1; i < doors.length; i++) if (!doors[i]!.dnk && (doors[i]!.status ?? "not_visited") === "not_visited") return doors[i]!.id;
  return null;
}

/** The door the walk opens on: the first with no result that is not struck, else the first. */
export function firstOpenDoor(doors: readonly PhoneDoor[]): string | null {
  return (doors.find((d) => !d.dnk && (d.status ?? "not_visited") === "not_visited") ?? doors[0])?.id ?? null;
}

const HELD_WORDS: Record<string, string> = {
  peddler_licence_required: "no peddler license on file when it arrived",
  // Legal 1 part 3: the server now answers acknowledge_required for a result with no license on file; the phone has no Acknowledge yet, so the result stays held (open item).
  acknowledge_required: "no peddler license on file when it arrived",
  do_not_knock_permanent: "this door is Do not knock for good",
  dnk_reason_required: "Do not knock needs a reason",
  key_reused: "this result was already used for a different one",
  http_403: "your access to canvassing has ended",
  http_404: "that door is no longer on the list",
};
const heldWhy = (h: HeldItem): string => {
  const own = HELD_WORDS[h.code];
  if (own) return S(own);
  return h.message.trim() ? sentence(h.message.trim()).replace(/\.$/, "") : S("the server refused it");
};

const mapAt = (box: { south: number; north: number; west: number; east: number }, lat: number, lng: number): string => {
  const x = box.east > box.west ? 6 + ((lng - box.west) / (box.east - box.west)) * 88 : 50;
  const y = box.north > box.south ? 6 + ((box.north - lat) / (box.north - box.south)) * 88 : 50;
  return `left:${x.toFixed(2)}%;top:${y.toFixed(2)}%`;
};

const SYNC_WORD: Record<Exclude<SyncWord, "">, string> = { phone: "On this phone", sending: "Sending", sent: "Sent", held: "Held" };

/** The history lines of an open door's record (the drawer's lines, with the recorder's name). */
function historyLines(body: BuildingCanvassBody, zone: string): Array<{ t: string }> {
  return body.history.slice(0, 10).map((e) => {
    const tail = `${e.by} · ${whenWords(e.at, zone)}`;
    if (e.kind === "note") return { t: `Note: ${e.note ?? ""} · ${tail}` }; // typed text stays as typed
    if (e.kind === "assign") return { t: `${e.assignedTo ? S("Assigned to {1}", e.assignedName ?? S("a member")) : S("Assignment cleared")} · ${tail}` };
    const why = e.status === "do_not_knock" ? ` (${e.dnkReasonWords ?? S("reason not recorded")})` : "";
    return { t: `${e.statusWords ?? S("A result")}${why} · ${tail}` };
  });
}

/** "Times are Central." for the four zones the company is likely in, each a whole sentence with its own word row; any other zone is named after a fixed lead. */
function timesWords(zone: string): string {
  const n = zoneName(zone);
  return n === "Central" ? S("Times are Central.") : n === "Mountain" ? S("Times are Mountain.") : n === "Eastern" ? S("Times are Eastern.") : n === "Pacific" ? S("Times are Pacific.") : S("Times are in the company's time zone, {1}.", n);
}

/** Every key the Canvass-Phone board reads from the page (pg*, shPage*, shPerm*), except the popups' (the page adds shp, shx, shMenuKey, shScrim, shCloseBtn). */
export function phoneValues(i: PhoneInput): Bag {
  const stored = i.stored;
  const zone = validZone(stored?.me.timeZone);
  const known = i.mounted && stored !== null;
  const mine = stored ? stored.me.membershipId : "";
  const outbox = i.outbox.filter((x) => x.membershipId === mine);
  const heldMine = i.held.filter((x) => x.membershipId === mine);
  const othersWaiting = i.outbox.length - outbox.length;
  const doors = phoneDoors(stored, outbox, heldMine, i.sent, i.sending, i.liveAt);
  const selId = i.selectedId && doors.some((d) => d.id === i.selectedId) ? i.selectedId : firstOpenDoor(doors);
  const k = doors.findIndex((d) => d.id === selId);
  const cur = k >= 0 ? doors[k]! : null;
  const lic = licenceLine(stored?.licence ?? null, stored?.me.timeZone, i.now);
  const offline = i.mounted && (!i.online);
  const pending = outbox.length > 0 || heldMine.length > 0;
  const nextTag = tagNext(doors, selId);
  const nextId = nextDoorId(doors, selId);
  const nodeAddr = (d: PhoneDoor): string => d.address ?? S("Residential building near {1}, {2}", d.lat.toFixed(3), d.lng.toFixed(3));

  // ---- the page's state: not offered (403), sign in (401 with nothing stored), or the walk
  const denied = i.read === "denied";
  const needSignIn = i.read === "signin" && stored === null;
  const pageOk = !denied && !needSignIn;

  // ---- counts: today's interested and inspection booked in the company's zone, queued results included; unknown when the phone has no time for a result
  const today = i.now ? dayIn(i.now, zone) : null;
  const tally = (status: string): string => {
    if (!stored || today === null) return UNKNOWN;
    let n = 0;
    for (const d of doors) {
      if (d.status !== status) continue;
      const t = d.at ? new Date(d.at) : null;
      if (!t || Number.isNaN(t.getTime())) return UNKNOWN;
      if (dayIn(t, zone) === today) n++;
    }
    return String(n);
  };
  const cnt = { doors: stored ? String(doors.length) : UNKNOWN, int: tally("interested"), insp: tally("inspection_booked") };

  // ---- the map strip: the doors' points in their own box; Do-not-knock points small
  const pts = [...doors.map((d) => ({ lat: d.lat, lng: d.lng })), ...(stored?.dnk.points ?? []).slice(0, DNK_DOTS)];
  const box = pts.length
    ? { south: Math.min(...pts.map((p) => p.lat)), north: Math.max(...pts.map((p) => p.lat)), west: Math.min(...pts.map((p) => p.lng)), east: Math.max(...pts.map((p) => p.lng)) }
    : { south: 0, north: 0, west: 0, east: 0 };
  const doorIds = new Set(doors.map((d) => d.id));
  const fp = [
    ...(stored?.dnk.points ?? []).filter((p) => !doorIds.has(p.id)).slice(0, DNK_DOTS).map((p) => ({ cls: "pg-fp pg-c5 is-small", pos: mapAt(box, p.lat, p.lng) })),
    ...doors.map((d) => ({ cls: `pg-fp pg-c${index(d.dnk ? "do_not_knock" : d.status)}`, pos: mapAt(box, d.lat, d.lng) })),
  ];

  // ---- the street: the one street every door shares, else "Your doors today"
  const streets = new Set(doors.map((d) => streetOf(d.address)));
  const oneStreet = doors.length > 0 && streets.size === 1 && [...streets][0] ? [...streets][0]! : null;

  // ---- the open door's sheet
  const write = true; // the page is offered only to a role that records (the server refuses the rest with 403)
  const detail = i.detail && cur && i.detail.id === cur.id ? i.detail : null;
  const body = detail?.state === "ok" ? detail.body : null;
  const locked = cur?.dnk === true;
  const status = cur?.status ?? null;
  const canSave = i.storeOpen;
  const why: Array<{ t: string }> = [];
  if (!i.storeOpen) why.push({ t: S("This phone could not open its storage. A door result cannot be saved here.") });
  if (write && cur && !locked && lic.onFile === false) why.push({ t: S("No peddler license is on file. A result you tap is still saved, and the server checks your license when it arrives. A result it refuses is held and not counted.") });
  if (write && cur && !locked && offline && i.storeOpen) why.push({ t: S("No signal. A result you tap is saved on this phone and sent when you are back online.") });
  if (write && cur && !locked && i.nvAsk === cur.id && status !== null && status !== "not_visited") why.push({ t: S(NOT_VISITED_WARNING) });
  if (write && cur && status === "inspection_booked" && offline && i.leadOffer.has(cur.id)) why.push({ t: S("Start a lead for this door once you are back online.") });
  if (othersWaiting > 0) why.push({ t: S("Results saved by another person on this phone wait for them to sign in.") });
  if (i.needsSignIn || i.read === "signin") why.push({ t: S("Sign in again to send the results saved on this phone.") });

  const tiles = CANVASS_RESULTS.map((r, n) => {
    const isDnk = r.key === "do_not_knock";
    const off = !canSave || (status === r.key);
    return {
      id: isDnk ? "kit-dnk-b" : `pg-tile-${n}`, label: S(r.words), dot: `kit-dot kit-s${n}`, pressed: status === r.key ? "true" : "false", popup: isDnk ? "dialog" : "false", off,
      go: () => { if (!cur || off) return; if (isDnk) i.act.openDnk(cur.id); else i.act.record(cur.id, r.key); },
    };
  });

  const dnkWhy = (() => {
    if (!cur?.dnk) return "";
    const why = cur.queuedReason ?? body?.dnkReason ?? null;
    return why === "sign_posted" ? S("Reason: Sign posted.") : why === "asked_not_to_return" ? S("Reason: Asked not to return.") : S("Reason: unknown.");
  })();

  const hist: Array<{ t: string }> = body ? historyLines(body, zone) : [];
  const histWait = detail?.state === "loading" ? S("History: reading…") : !body ? S("History: unknown with no signal.") : "";
  const links = body?.directions ?? (cur ? directionsLinks(cur.lat, cur.lng) : null);

  const syncLine = cur && cur.sync ? ` · ${S(SYNC_WORD[cur.sync])}` : "";
  const pgD = cur
    ? {
        id: shortId(cur.id), label: nodeAddr(cur),
        line: `${shortId(cur.id)} · ${S("door {1} of {2} today", k + 1, doors.length)} · ${S(statusWords(cur.dnk && status === null ? "do_not_knock" : status))}${syncLine}`,
        dnk: cur.dnk, dnkWhy,
        held: cur.held !== null, heldLine: cur.held ? S("Held: {1}. {2} was not counted.", heldWhy(cur.held), S(statusWords(cur.held.status))) : "",
        ro: false, roLine: "",
        tilesOn: !locked && write, tiles, why,
        back: false, backV: "", backErr: "", backBad: "false", backDesc: null,
        leadNow: i.online && status === "inspection_booked" && i.leadOffer.has(cur.id),
        lead: "", leadHref: "",
        write, note: i.note, noteLen: i.note.length.toLocaleString("en-US"), noteErr: i.noteErr, noteBad: i.noteErr ? "true" : "false", noteDesc: i.noteErr ? "pg-note-h pg-note-err" : "pg-note-h",
        first: k <= 0, last: nextId === null,
        hist: hist.length ? hist : histWait ? [{ t: histWait }] : [], histNone: body !== null && hist.length === 0,
      }
    : {
        id: "", label: known ? S("No doors today") : S("Reading your doors…"),
        line: known ? S("No doors are assigned to you right now.") : "",
        dnk: false, dnkWhy: "", held: false, heldLine: "", ro: false, roLine: "", tilesOn: false, tiles: [], why: why, back: false, backV: "", backErr: "", backBad: "false", backDesc: null,
        leadNow: false, lead: "", leadHref: "", write: false, note: "", noteLen: "0", noteErr: "", noteBad: "false", noteDesc: "pg-note-h", first: true, last: true, hist: [], histNone: false,
      };

  const rows = doors.map((d) => ({
    id: d.id,
    label: nodeAddr(d),
    sub: `${shortId(d.id)} · ${S(statusWords(d.dnk && d.status === null ? "do_not_knock" : d.status))}${d.sync ? ` · ${S(SYNC_WORD[d.sync])}` : ""}`,
    dot: `kit-dot kit-s${index(d.dnk ? "do_not_knock" : d.status)}`,
    cls: `pg-row sv-f${d.dnk ? " is-dnk" : ""}`,
    cur: d.id === selId ? "true" : null,
    next: d.id === nextTag,
    lead: "",
    pick: () => { if (d.id !== selId) i.act.pick(d.id); },
  }));

  const mapCap = cur ? (nextTag ? S("ringed: {1} · next door {2}", shortId(cur.id), shortId(nextTag)) : S("ringed: {1} · no next door", shortId(cur.id))) : S("No doors to map");
  const helpRows = [
    ["Door results", "Saved on this phone at once and sent when you are back online. Each shows On this phone, Sending, Sent or Held."],
    ["Do not knock", "Saved the same way, with its reason. A door on the do-not-knock list stays struck and takes no result."],
    ["Your peddler license", "Your license on file is read from this phone. A result is saved either way, and the server checks it again when it arrives. A result it refuses is Held and not counted."],
    ["Inspection booked", "The result is saved. Start a lead for this door is offered when you are back online."],
    ["A note you type", "Waits on this screen until you have a signal. It is lost if you close the page."],
    ["The door list, the map strip and history", "The list and the map strip show what this phone last received. History needs a connection."],
    ["Directions", "Open in your maps app at the building’s position"],
  ].map(([what, how]) => ({ what: S(what!), how: S(how!) }));

  const name = stored?.me.name.trim() ? stored.me.name : UNKNOWN;
  const roleWords = stored ? ({ owner_admin: "Owner", project_manager: "Project manager", estimator: "Sales" } as Record<string, string>)[stored.me.role] ?? stored.me.role : UNKNOWN;

  return {
    shPageOk: pageOk,
    shPageDenied: !pageOk,
    shPermTitle: denied ? S("This page is for canvassers") : S("Sign in to see your doors"),
    shPermText: denied ? S("Your role does not take part in canvassing. The Owner or an Admin can say who does.") : S("Your sign-in ended. Results saved on this phone stay here and are sent after you sign in."),
    shPermLink: denied ? S("Open Rooftec") : S("Sign in"),
    shPermHref: denied ? "/" : "/sign-in?next=%2Fcanvass%2Fphone",
    shSideCls: "",

    pgHeading: S("Your doors"),
    pgMapStreetLabel: cur ? streetOf(cur.address) ?? S("Address unknown") : S("Address unknown"),
    pgOrderHint: stored ? (doors.length === 1 ? S("1 door in street order. A struck door is Do not knock.") : S("{1} doors in street order. A struck door is Do not knock.", doors.length)) : S("Doors: unknown. A struck door is Do not knock."),
    pgTimesHint: stored?.me.timeZone ? timesWords(zone) : S("Times are in the company's time zone: unknown."),

    pgWho: known ? `${name} · ${roleWords}` : UNKNOWN,
    pgMeAria: known ? S("{1}, profile menu", name) : S("Profile menu"),
    pgInit: known && stored!.me.name.trim() ? initials(stored!.me.name) : "?",
    pgAvStyle: AVATAR,
    pgLic: lic.text, pgLicCls: lic.cls,
    pgOn: i.mounted && i.online && i.read === "ok" && !pending && i.storeOpen,
    pgOff: offline,
    pgBan: offline && i.banOpen && i.storeOpen,
    pgSyncX: i.banOpen ? "true" : "false",
    pgSyncTog: i.act.toggleBan,
    pgDnkAge: dnkAgeLine(stored?.asOf, stored?.me.timeZone, i.now),
    pgTryAgain: i.act.tryAgain,
    pgProf: i.act.openProfile, pgHelpOpen: i.act.openHelp,
    pgHelpRows: helpRows,

    pgMapAria: cur ? S("Map of today's {1} doors, {2} ringed.", doors.length, shortId(cur.id)) : S("Map of today's doors: none."),
    pgMapSt: [], pgMapAv: [], pgMapStL: [],
    pgMapFp: fp,
    pgRingPos: cur ? mapAt(box, cur.lat, cur.lng) : "display:none",
    pgMapCap: mapCap,
    pgCnt: cnt,
    pgStreet: oneStreet ?? S("Your doors today"),
    pgRows: rows,
    pgD,
    pgPrev: i.act.prev, pgNext: i.act.next,
    pgBackIn: () => undefined, pgBackSave: () => undefined,
    pgNoteIn: (e: { target?: { value?: string } }) => i.act.setNote(String(e?.target?.value ?? "").slice(0, 1000)),
    pgNoteSave: () => { if (cur && !offline) i.act.saveNote(cur.id); },
    pgDir: () => { if (links) i.act.directions(links); },
    pgLeadNow: () => { if (cur) i.act.leadNow(cur.id); },
    pgAskText: i.askId ? S("{1} is recorded as Inspection booked. Start a lead opens the map at this building.", shortId(i.askId)) : "",
    pgAskNo: i.act.askNo,
    pgAskYes: () => { if (i.askId) i.act.askYes(i.askId); },
  };
}

/**
 * The notice after a send. "Back online." belongs only to a send that follows a time the phone was offline (or could not reach the server);
 * an online save keeps its own saved message. A result the server holds is told either way.
 */
export function syncNotice(sum: { sent: number; held: number }, wasOffline: boolean): { backOnline: boolean } | null {
  if (sum.sent > 0 || sum.held > 0) return wasOffline || sum.held > 0 ? { backOnline: wasOffline } : null;
  return null;
}
