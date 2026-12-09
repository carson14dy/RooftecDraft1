// A8b's cases (plan 4.1: Sales phone, Crew phone, Canvass phone): see capture.ts for what a case is. Kept in its own file
// so the parallel lanes' rows do not meet in one list; capture.ts adds them to CASES.
//
// Picture budget (plan 1.5 caps the pictures): the plan asks for these three boards at 390 x 844, as their default users
// (Gabe on the Sales phone, Jaran on the Crew phone with its offline bar, Eli on the Canvass phone), so those are the
// three plain pictures, whole pages. The plan's "phone frame stretches on a wider phone" is one whole page of each board
// at 430 x 932. Every other view (a screen, a role, a connection state, a sheet a press opens) is the first screen only.
// The crew phone and the shell are also drawn in Español (Carson, 2026-11-17, rows W38 and W60): the `language` tweak.
//
// Not compared, with the reason (docs/tasks/A8b.md): the quote's "Show the customer" sheet (PG-COPY on the quote, which needs
// an approved quote version the sample data does not hold until the walk; the inspection report's PG-COPY is compared) and
// the quote's send sheet (P-31, same reason); the page's `conflict` tweak (the kit's stale-record state, drawn in the kit
// sheets A6 compares, not by these three pages); the Canvass phone's "Held" result (a result saved offline whose licence
// is gone on arrival: the only Held path needs a clock-timed send after Try again and a lapsed licence, which no first
// screen reaches without a sample-data change).
import type { Case, Step } from "./capture";

const phone = { width: 390, height: 844 };
const wider = { width: 430, height: 932 };
const first = { firstScreen: true } as const;
const sheet = (id: string) => `[data-sh-pop="${id}"]`;
const OFFLINE = { connection: "offline" };
const viewAs = (v: string) => ({ "rooftec.viewAs": v });
const PROFILE: Step = { click: "#pg-me-b" };

/** One Sales phone view: `hash` is the design's own hash (`#screen=<screen>&job=<job>`), also the app's. */
const sales = (id: string, shows: string, more: Partial<Case> & { hash?: string } = {}): Case => {
  const { hash, ...rest } = more;
  return { id: `sales-${id}-390x844`, board: "Field-Sales", app: `/sales${hash ?? ""}`, ...(hash ? { designHash: hash } : {}), ...phone, shows, ...first, ...rest };
};
/** One Crew phone view: `hash` is the design's own hash (`#job=<job>&tab=<tab>`), also the app's. */
const crew = (id: string, shows: string, more: Partial<Case> & { hash?: string } = {}): Case => {
  const { hash, ...rest } = more;
  return { id: `crew-${id}-390x844`, board: "Survey2-Crew", app: `/crew${hash ?? ""}`, ...(hash ? { designHash: hash } : {}), ...phone, shows, ...first, ...rest };
};
/** One Canvass phone view. */
const canvass = (id: string, shows: string, more: Partial<Case> = {}): Case => ({ id: `canvass-phone-${id}-390x844`, board: "Canvass-Phone", app: "/canvass/phone", ...phone, shows, ...first, ...more });

export const A8B: Case[] = [
  // The plain artboards, as their default users, whole pages at 390 x 844, and each on a wider phone (430 x 932).
  { id: "sales-390x844", board: "Field-Sales", app: "/sales", ...phone },
  { id: "crew-390x844", board: "Survey2-Crew", app: "/crew", ...phone },
  { id: "canvass-phone-390x844", board: "Canvass-Phone", app: "/canvass/phone", ...phone },
  { id: "sales-430x932", board: "Field-Sales", app: "/sales", ...wider },
  { id: "crew-430x932", board: "Survey2-Crew", app: "/crew", ...wider },
  { id: "canvass-phone-430x932", board: "Canvass-Phone", app: "/canvass/phone", ...wider },

  // The Sales phone: the role gate (the General contractor and the Project manager are not offered it), the connection,
  // a job as its own, as a covered one and as one Connect-to-view locks offline, each step screen, and the sheets a press opens.
  sales("gate-gc", "#sh-perm-h", { storage: viewAs("gc") }),
  sales("gate-pm", '#pg-gate-h:has-text("This phone is signed in as Gabe")', { storage: viewAs("pm") }),
  sales("today-offline", ".pg-pill.is-off", { props: OFFLINE }),
  sales("job-1045", '#pg-h1:has-text("P-1045 · Dana Whitfield")', { hash: "#screen=job&job=P-1045" }),
  sales("job-1043", '#pg-h1:has-text("P-1043 · Riley Stone")', { hash: "#screen=job&job=P-1043" }),
  sales("job-1041-offline", "#pg-lock-h", { hash: "#screen=job&job=P-1041", props: OFFLINE }),
  sales("inspect", "#pg-l-layers", { hash: "#screen=inspect&job=P-1045" }),
  sales("wrap", "#pg-sum-h", { hash: "#screen=wrap&job=P-1045" }),
  sales("quote", "#pg-qs-h", { hash: "#screen=quote" }),
  sales("uploads-offline", '#pg-u-why:has-text("Uploading needs a connection")', { hash: "#screen=uploads", props: OFFLINE }),
  sales("measure", '#pg-secs-h:has-text("Structure and sections")', { hash: "#screen=measure&job=P-1045" }),
  sales("camera", '#pg-cam-h:has-text("Photos for P-1045")', { hash: "#screen=camera&job=P-1045" }),
  sales("inspection-copy", sheet("PG-COPY"), { hash: "#screen=inspect&job=P-1041", steps: [{ click: 'button:has-text("Preview the inspection report")' }] }),
  sales("new-lead", sheet("P-15"), { steps: [{ click: ".pg-fab" }] }),
  sales("outcome", sheet("P-102"), { hash: "#screen=wrap&job=P-1045", steps: [{ click: 'button:has-text("Record the outcome")' }] }),
  sales("help", sheet("PG-HELP"), { steps: [PROFILE, { click: 'button:has-text("Help: what works offline")' }] }),

  // Above the 480 px cap (each phone sheet: `.pg-phone{max-width:480px}`; only Field-Sales.css draws side borders, dropped at
  // max-width:480px): the frame stops at 480. `shows` only says the phone drew; the width is what the picture compares
  // with the design (the probe measured 480 on all three, docs/tasks/A8b.md).
  { id: "sales-600x900", board: "Field-Sales", app: "/sales", width: 600, height: 900, shows: ".pg-phone #pg-h1", ...first },
  { id: "crew-600x900", board: "Survey2-Crew", app: "/crew", width: 600, height: 900, shows: ".pg-phone #pg-h1", ...first },
  { id: "canvass-phone-600x900", board: "Canvass-Phone", app: "/canvass/phone", width: 600, height: 900, shows: ".pg-phone #pg-h1", ...first },

  // The Crew phone: the connection, its other tabs and the closeout job, the Español pictures, a role that sees more and one that sees less.
  // Online is reached as a person reaches it: from the default offline phone, press its own "Try again" (Survey2-Crew.logic.ts pgTryAgain),
  // which brings the phone back and drains the queue. No connection prop: the two harnesses apply tweaks at different moments (before mount in
  // the app, after mount in the design), and only this phone reacts to the offline-to-online transition, so a connection prop would draw the
  // "Back online" bar on the design side alone (93,779 px). The steady online state is therefore not compared.
  crew("back-online", '.pg-ban.is-on:has-text("Back online. Uploading")', { steps: [{ click: 'button:has-text("Try again")' }] }),
  crew("photos", '#pg-h1:has-text("Photos")', { hash: "#tab=photos" }),
  crew("notes", '#pg-h1:has-text("Notes")', { hash: "#tab=notes" }),
  crew("uploads", '#pg-h1:has-text("Uploads")', { hash: "#tab=uploads" }),
  crew("closeout-1032", '#pg-h1:has-text("3310 S Juniper Ln")', { hash: "#job=P-1032&tab=today" }),
  crew("work-order", sheet("PG-WO"), { steps: [{ click: 'button:has-text("Open the work order")' }] }),
  crew("hidden-condition", sheet("PG-HC"), { steps: [{ click: 'button:has-text("Found a hidden condition")' }] }),
  crew("profile", sheet("PG-PROF"), { steps: [PROFILE] }),
  crew("owner-uploads", 'button:has-text("Recover photos")', { hash: "#tab=uploads", storage: viewAs("owner"), steps: [{ scroll: 'button:has-text("Recover photos")' }] }),
  crew("pm", 'p:has-text("Read only. Jaran works from this phone.")', { storage: viewAs("pm") }),
  { id: "crew-es-390x844", board: "Survey2-Crew", app: "/crew", ...phone, props: { language: "Español" }, shows: '#pg-day-h:has-text("Su día")' },
  // The shell in Español, the first screen at both sizes (the shell template, `_Shell`).
  { id: "shell-es-1440x900", board: "_Shell", app: "/shell", width: 1440, height: 900, props: { language: "Español" }, shows: 'a.sv-nl:has-text("Proyectos")', ...first },
  { id: "shell-es-390x844", board: "_Shell", app: "/shell", ...phone, props: { language: "Español" }, shows: 'a.sv-logo[aria-label="Inicio de Rooftec"]', ...first },

  // The Canvass phone: the connection and its sync note, the General contractor (not offered it), the Project manager, doors, results and the sheets they open.
  canvass("offline", ".pg-pill.is-off", { props: OFFLINE }),
  canvass("offline-note", "#pg-ban", { props: OFFLINE, steps: [{ click: ".pg-pill.is-off" }] }),
  canvass("gate-gc", "#sh-perm-h", { storage: viewAs("gc") }),
  canvass("pm", '.pg-tt p:has-text("No peddler license on file")', { storage: viewAs("pm") }),
  canvass("interested", '.sh-toast:has-text("Interested recorded")', { steps: [{ click: "#pg-tile-3" }] }),
  canvass("do-not-knock", sheet("P-100"), { steps: [{ click: "#kit-dnk-b" }] }),
  canvass("inspection-booked", sheet("PG-ASK"), { steps: [{ click: "#pg-tile-4" }] }),
  canvass("offline-tap", '.sh-toast:has-text("saved on this phone")', { props: OFFLINE, steps: [{ click: "#pg-tile-3" }] }),
  canvass("come-back", "#pg-back", { steps: [{ click: "#pg-tile-6" }] }),
  canvass("help", sheet("PG-HELP"), { steps: [PROFILE, { click: 'button:has-text("Help")' }] }),
];
