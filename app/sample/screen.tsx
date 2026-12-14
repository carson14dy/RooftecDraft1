// One screen of the sample test build (plan 1.3, Stage 1): the route reads which design file its address shows,
// loads that file's generated screen, design logic and page sheet, and mounts it with the bridge (app/ui/dc.ts) on
// the design's sample data. Test builds only; the production app never imports app/sample/.
//
// The screens keep the design's own behaviour: a link to another design file loads that screen's address as a new
// page (as each click in the canvas loads the next file), and a link within the same file only changes the hash.
import { createElement, useEffect, useRef, type ReactNode } from "react";
import { type MetaFunction, useMatches, useParams } from "react-router";

import { BOARDS } from "../../draft/boards";
import { readOverrides } from "../../draft/overrides";
import { boardProps, mountBoard, type BoardMeta, type LogicClass, type Screen as ScreenFn } from "../ui/dc";
import type { Bag } from "../ui/runtime";
import { addressFor, boardInPath, pickBoard, ROUTES, routeId } from "./addresses";
import { mark, overviewFor, takeMark } from "./memory";
import type { ShellModule } from "./settings-client";
import type { DocsModule } from "./document-design";

type ScreenModule = { default: ScreenFn; meta: BoardMeta; Page?: (v: Bag) => ReactNode; PageBody?: (v: Bag) => ReactNode; PageAfter?: (v: Bag) => ReactNode };
type LogicModule = { default: LogicClass };

const screens = import.meta.glob<ScreenModule>("../ui/generated/*.tsx");
const logics = import.meta.glob<LogicModule>("../ui/legacy/*.logic.ts");
const sheets = import.meta.glob<string>("../styles/pages/*.css", { query: "?url", import: "default" });
type Block = (v: Bag) => ReactNode;
const shellBlocks = import.meta.glob<{ Kit: Block; Sheets: Block }>("../ui/generated/_shell/index.ts");

const ROW = new Map(ROUTES.map(([path, file]) => [routeId(path), { path, file }]));

export const meta: MetaFunction = ({ matches }) => {
  const id = matches[matches.length - 1]?.id ?? "";
  const file = ROW.get(id)?.file;
  return [{ title: BOARDS.find((b) => b.file === file)?.title ?? "Rooftec" }];
};

/** The board mounted in this document, if any (one per document, as in the canvas), and the element it went in. */
let mounted: { file: string; el: HTMLElement } | null = null;
let startedIn: HTMLElement | null = null;

function load<T>(mods: Record<string, () => Promise<T>>, path: string): Promise<T> {
  const fn = mods[path];
  return fn ? fn() : Promise.reject(new Error("no module " + path));
}

/** The path and query for the mounted board's current hash, written over the address without a new history entry. */
function syncPath(): void {
  if (!mounted) return;
  seenHash = window.location.hash;
  const to = addressFor(mounted.file, window.location.hash);
  if (to && to !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", to + window.location.hash);
}

/** The hash the mounted board last handled: a hashchange, or the address writer after the board's own move. */
let seenHash = "";

/** The key in history.state that names the board an entry showed, so Back and Forward reopen that board. */
const STATE_KEY = "rooftecSampleFile";

function stateFile(): string | null {
  try {
    const v = (window.history.state as Record<string, unknown> | null)?.[STATE_KEY];
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

function withFile(file: string): Record<string, unknown> {
  const s = window.history.state;
  return { ...(s && typeof s === "object" ? (s as Record<string, unknown>) : {}), [STATE_KEY]: file };
}

/**
 * Opens a design link: the same file with a hash stays on this page (hash only), any other file loads its address as
 * a new page. Two files can share one address (the Overview and the Lead tab at /projects/:job): there a plain
 * location.assign would only move the hash and keep the old board, so the entry is written first and the page is
 * reloaded, and the board the link named is the one that loads.
 */
function follow(file: string, hash: string): void {
  if (mounted && file === mounted.file && hash) {
    if (hash !== window.location.hash) window.location.hash = hash;
    syncPath();
    return;
  }
  const to = addressFor(file, hash);
  if (!to) return;
  mark(to, file);
  if (to === window.location.pathname + window.location.search) {
    window.history.pushState(withFile(file), "", to + hash);
    window.location.reload();
    return;
  }
  window.location.assign(to + hash);
}

let wired = false;
function wire(): void {
  if (wired) return;
  wired = true;
  // After the page's own handlers (bubble phase on the document), so a handler that prevents the link wins.
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!a) return;
    const target = a.getAttribute("target");
    if ((target && target !== "_self") || a.hasAttribute("download")) return;
    let u: URL;
    try {
      u = new URL(a.getAttribute("href") ?? "", window.location.href);
    } catch {
      return;
    }
    if (u.origin !== window.location.origin) return;
    const file = boardInPath(u.pathname);
    if (!file) return;
    e.preventDefault();
    follow(file, u.hash);
  });
  window.addEventListener("hashchange", syncPath);
  // Back and Forward between two entries of one board that differ in path as well as hash (the address writer gives the
  // entries their own paths): Chrome then fires popstate and no hashchange, so the design's own hash handler (which
  // moves its pane or job) never runs and the page keeps the pane it showed. One task later, if no hashchange came and
  // the hash is not the one the board handled, send it the event the design listens for.
  window.addEventListener("popstate", () => {
    setTimeout(() => {
      if (!mounted || window.location.hash === seenHash) return;
      const oldURL = window.location.href.replace(/#.*$/, "") + seenHash;
      seenHash = window.location.hash;
      window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
    }, 0);
  });
}

/** Boards whose design logic moved from app/ui/legacy/ to ./<board>-design.ts and stands on the shared shell logic alone (logic moves, 2026-12-14). */
const SHELL_DESIGN: Record<string, () => Promise<(shell: ShellModule) => LogicClass>> = {
  TeamHub: () => import("./teamhub-design").then((m) => m.sampleTeamHub),
  "TeamHub-Customers": () => import("./teamhub-customers-design").then((m) => m.sampleTeamHubCustomers),
  CustomerDrawer: () => import("./customer-drawer-design").then((m) => m.sampleCustomerDrawer),
  "Survey2-Project": () => import("./overview-design").then((m) => m.sampleOverview),
  "Project-Lead": () => import("./lead-design").then((m) => m.sampleLead),
  "Project-Measure": () => import("./measure-design").then((m) => m.sampleMeasure),
  "Project-Materials": () => import("./materials-design").then((m) => m.sampleMaterials),
  "Project-Closeout": () => import("./closeout-design").then((m) => m.sampleCloseout),
  "Survey2-Quote": () => import("./quote-design").then((m) => m.sampleQuote),
  "Project-Payments": () => import("./payments-design").then((m) => m.samplePayments),
  "Pricebook": () => import("./pricebook-design").then((m) => m.samplePricebook),
  Canvass: () => import("./canvass-design").then((m) => m.sampleCanvass),
  "Canvass-Phone": () => import("./canvass-phone-design").then((m) => m.sampleCanvassPhone),
  "Artboard-brj7": () => import("./dashboard-design").then((m) => m.sampleDashboard),
  Pipeline: () => import("./pipeline-design").then((m) => m.samplePipeline),
  Reports: () => import("./reports-design").then((m) => m.sampleReports),
  Tools: () => import("./tools-design").then((m) => m.sampleTools),
  Index: () => import("./index-design").then((m) => m.sampleIndex),
};

/** Moved boards that stand on the shared shell logic and the design's document logic (logic moves, 2026-12-14). */
const DOCS_DESIGN: Record<string, () => Promise<(shell: ShellModule, docs: DocsModule) => LogicClass>> = {
  "Customer-Link": () => import("./customer-link-design").then((m) => m.sampleCustomerLink),
};

/**
 * The design's logic for a board, or, for a board whose logic was rewritten (tools/port REWRITTEN), the production
 * module on the sample's fixture client. Sign in loads nothing from app/ui/legacy; Settings loads only _shell.logic (its frame's base class, below).
 */
async function logicFor(file: string): Promise<LogicModule> {
  if (file === "SignIn") return { default: (await import("./signin-client")).SampleSignIn };
  if (file === "Settings") {
    // A50b: the production values builder on the sample's fixture. It stands on the design's shared shell logic (the sample frame reads
    // the frame's values from the board's own ShellLogic instance), which is loaded here, from the same glob as every other board's.
    const [shell, { sampleSettings }] = await Promise.all([load(logics, "../ui/legacy/_shell.logic.ts") as unknown as Promise<ShellModule>, import("./settings-client")]);
    return { default: sampleSettings(shell, { onAddress: syncPath }) };
  }
  if (file === "Project-Production") {
    // A36b: the design's own logic for the board, relocated to ./production-design.ts when the live page's logic was rewritten. Like Settings it stands on the shared shell logic, loaded here.
    const [shell, { sampleProduction }] = await Promise.all([load(logics, "../ui/legacy/_shell.logic.ts") as unknown as Promise<ShellModule>, import("./production-design")]);
    return { default: sampleProduction(shell) };
  }
  if (file === "Project-Agreement") {
    // Logic rewrite (2026-12-13): the design's own logic for the board, relocated to ./agreement-design.ts on A36b's pattern. It stands on the shared shell logic, loaded here.
    const [shell, { sampleAgreement }] = await Promise.all([load(logics, "../ui/legacy/_shell.logic.ts") as unknown as Promise<ShellModule>, import("./agreement-design")]);
    return { default: sampleAgreement(shell) };
  }
  if (file === "Document") {
    // Logic rewrite (2026-12-13): the design's own logic for the board, relocated to ./document-design.ts. It stands on the shared shell logic and the document logic, loaded here.
    const [shell, docs, { sampleDocument }] = await Promise.all([
      load(logics, "../ui/legacy/_shell.logic.ts") as unknown as Promise<ShellModule>,
      load(logics, "../ui/legacy/_docs.logic.ts") as unknown as Promise<DocsModule>,
      import("./document-design"),
    ]);
    return { default: sampleDocument(shell, docs) };
  }
  const moved = SHELL_DESIGN[file];
  if (moved) {
    // Logic moves (2026-12-14): the design's own logic for the board, relocated to ./<board>-design.ts on A36b's pattern. It stands on the shared shell logic, loaded here.
    const [shell, make] = await Promise.all([load(logics, "../ui/legacy/_shell.logic.ts") as unknown as Promise<ShellModule>, moved()]);
    return { default: make(shell) };
  }
  const movedDocs = DOCS_DESIGN[file];
  if (movedDocs) {
    // Logic moves (2026-12-14): as above, for a board that extends the design's document logic, loaded here too.
    const [shell, docs, make] = await Promise.all([
      load(logics, "../ui/legacy/_shell.logic.ts") as unknown as Promise<ShellModule>,
      load(logics, "../ui/legacy/_docs.logic.ts") as unknown as Promise<DocsModule>,
      movedDocs(),
    ]);
    return { default: make(shell, docs) };
  }
  return load(logics, `../ui/legacy/${file}.logic.ts`);
}

async function start(el: HTMLElement, routePath: string, routeFile: string, params: Record<string, string | undefined>): Promise<void> {
  wire();
  // The file a link named (memory.ts), else the file this history entry showed before (Back, Forward, reload).
  const marked = takeMark(window.location.pathname + window.location.search) ?? stateFile();
  // Only /projects/:job holds two design files (the Overview and the Lead tab); the rule there reads the registry.
  const overview = routePath === "projects/:job" ? await overviewFor(marked) : () => "Survey2-Project" as const;
  const pick = pickBoard(routePath, routeFile, params, window.location.search, window.location.hash, overview);
  if (pick.hash !== null) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + pick.hash);
  const file = pick.file;
  mounted = { file, el };
  seenHash = window.location.hash;
  window.history.replaceState(withFile(file), "", window.location.href);
  const [screen, logic, href] = await Promise.all([
    load(screens, `../ui/generated/${file}.tsx`),
    logicFor(file),
    load(sheets, `../styles/pages/${file}.css`),
  ]);
  // One page sheet per document (the design files reuse class names with different rules), after the shared sheet.
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.setAttribute("data-dc-page", "");
  await new Promise<void>((done) => {
    link.onload = () => done();
    link.onerror = () => done();
    document.head.appendChild(link);
  });
  try {
    await document.fonts.ready;
  } catch {
    // no fonts API: render with what has loaded
  }
  document.title = screen.meta.title;
  const props = boardProps(screen.meta, readOverrides());
  const { Page, PageBody, PageAfter } = screen;
  // An office page is drawn inside the office frame (A4, ./office.tsx); every other screen as its whole board.
  if (Page && PageAfter) {
    const [shared, { SampleOffice, withInstance }] = await Promise.all([load(shellBlocks, "../ui/generated/_shell/index.ts"), import("./office")]);
    mountBoard(el, file, withInstance(logic.default, { onAddress: syncPath }), (v) => createElement(SampleOffice, { v, file, Page, PageBody, PageAfter, shared }), props);
  } else {
    // B7: a board outside the office frame (the phones, the link page, sign-in, the paper) keeps the design's own
    // springs, which read window.Motion, until its own task ports it (A8a, A8b). An office page gets none: the frame
    // moves its toolbar and mini popups itself (app/motion/bounce.ts), so the design's code there finds no Motion.
    const { animate, hover, press } = await import("motion");
    (window as unknown as { Motion: unknown }).Motion = { animate, hover, press };
    mountBoard(el, file, logic.default, screen.default, props);
  }
  document.documentElement.setAttribute("data-dc-mounted", file);
}

export default function SampleScreen() {
  const ref = useRef<HTMLDivElement>(null);
  const matches = useMatches();
  const params = useParams();
  const id = matches[matches.length - 1]?.id ?? "";
  useEffect(() => {
    const el = ref.current;
    const row = ROW.get(id);
    if (!el || !row) return;
    if (startedIn) {
      // A second effect on the same element is React's development double run; a new element means the router
      // moved to another screen inside this document (Back after a hash link): load that address as its own page.
      if (startedIn !== el) window.location.reload();
      return;
    }
    startedIn = el;
    start(el, row.path, row.file, params).catch((e: unknown) => {
      console.error(e);
      el.textContent = "This screen did not load: " + String((e as Error)?.message ?? e);
    });
    // The board lives for the document: it is mounted once, whatever the router does later (see above).
  }, []);
  return <div id="dc-root" ref={ref} />;
}
