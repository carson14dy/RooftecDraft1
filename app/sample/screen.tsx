// One screen of the sample test build (plan 1.3, Stage 1): the route reads which design file its address shows,
// loads that file's generated screen, design logic and page sheet, and mounts it with the bridge (app/ui/dc.ts) on
// the design's sample data. Test builds only; the production app never imports app/sample/.
//
// The screens keep the design's own behaviour: a link to another design file loads that screen's address as a new
// page (as each click in the canvas loads the next file), and a link within the same file only changes the hash.
import { animate, hover, press } from "motion";
import { useEffect, useRef } from "react";
import { type MetaFunction, useMatches, useParams } from "react-router";

import { BOARDS } from "../../draft/boards";
import { readOverrides } from "../../draft/overrides";
import { boardProps, mountBoard, type BoardMeta, type LogicClass, type Screen as ScreenFn } from "../ui/dc";
import { addressFor, boardInPath, pickBoard, ROUTES, routeId } from "./addresses";
import { mark, overviewFor, takeMark } from "./memory";

type ScreenModule = { default: ScreenFn; meta: BoardMeta };
type LogicModule = { default: LogicClass };

const screens = import.meta.glob<ScreenModule>("../ui/generated/*.tsx");
const logics = import.meta.glob<LogicModule>("../ui/legacy/*.logic.ts");
const sheets = import.meta.glob<string>("../styles/pages/*.css", { query: "?url", import: "default" });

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
  const to = addressFor(mounted.file, window.location.hash);
  if (to && to !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", to + window.location.hash);
}

/** Opens a design link: the same file with a hash stays on this page (hash only), any other loads its address. */
function follow(file: string, hash: string): void {
  if (mounted && file === mounted.file && hash) {
    if (hash !== window.location.hash) window.location.hash = hash;
    syncPath();
    return;
  }
  const to = addressFor(file, hash);
  if (!to) return;
  mark(to, file);
  window.location.assign(to + hash);
}

let wired = false;
function wire(): void {
  if (wired) return;
  wired = true;
  // B7: the design logic reads window.Motion for the spring on hover and press.
  (window as unknown as { Motion: unknown }).Motion = { animate, hover, press };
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
}

async function start(el: HTMLElement, routePath: string, routeFile: string, params: Record<string, string | undefined>): Promise<void> {
  wire();
  const marked = takeMark(window.location.pathname + window.location.search);
  // Only /projects/:job holds two design files (the Overview and the Lead tab); the rule there reads the registry.
  const overview = routePath === "projects/:job" ? await overviewFor(marked) : () => "Survey2-Project" as const;
  const pick = pickBoard(routePath, routeFile, params, window.location.search, window.location.hash, overview);
  if (pick.hash !== null) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + pick.hash);
  const file = pick.file;
  mounted = { file, el };
  const [screen, logic, href] = await Promise.all([
    load(screens, `../ui/generated/${file}.tsx`),
    load(logics, `../ui/legacy/${file}.logic.ts`),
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
  mountBoard(el, file, logic.default, screen.default, boardProps(screen.meta, readOverrides()));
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
