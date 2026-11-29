// Draft board entry (SPEC 6.2). Test builds only: production never imports anything under draft/.
// Each board is its own document (B6): this script reads the board name from <meta name="dc-file">, loads that
// board's screen, design logic and page sheet, and mounts it with the bridge.
import "./fonts.css";
// the design's shared styles: the three base sheets, in this order, are the pin's shared style text (A2)
import "../app/styles/tokens.css";
import "../app/styles/shell.css";
import "../app/styles/kit.css";
import { animate, hover, press } from "motion";

import { boardProps, mountBoard, type BoardMeta, type LogicClass, type Screen } from "../app/ui/dc";
import { readOverrides } from "./overrides";
import { partGClass } from "./part-g";

type ScreenModule = { default: Screen; meta: BoardMeta };
type LogicModule = { default: LogicClass };

// B7: the logic reads window.Motion for the spring on hover and press.
(window as unknown as { Motion: unknown }).Motion = { animate, hover, press };

const screens = import.meta.glob<ScreenModule>("../app/ui/generated/*.tsx");
const logics = import.meta.glob<LogicModule>("../app/ui/legacy/*.logic.ts");
const sheets = import.meta.glob<string>("../app/styles/pages/*.css", { query: "?url", import: "default" });

function pick<T>(mods: Record<string, () => Promise<T>>, path: string): () => Promise<T> {
  const load = mods[path];
  if (!load) throw new Error("draft: no module " + path);
  return load;
}

async function start(): Promise<void> {
  const file = document.querySelector('meta[name="dc-file"]')?.getAttribute("content") ?? "";
  const root = document.getElementById("dc-root");
  if (!file || !root) throw new Error("draft: page has no dc-file meta or #dc-root");
  const [screen, logic, href] = await Promise.all([
    pick(screens, `../app/ui/generated/${file}.tsx`)(),
    pick(logics, `../app/ui/legacy/${file}.logic.ts`)(),
    pick(sheets, `../app/styles/pages/${file}.css`)(),
  ]);
  // One page sheet per document (SPEC 5.3), after the shared sheet; wait for it, then for the fonts.
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.setAttribute("data-dc-page", "");
  await new Promise<void>((done) => {
    link.onload = () => done();
    link.onerror = () => done();
    document.head.appendChild(link);
  });
  if (document.querySelectorAll("link[data-dc-page]").length !== 1) throw new Error("draft: more than one page sheet");
  // Mount as the design runtime does: before the faces have loaded (fonts load lazily, when text first asks for
  // them). Loading them first was tried and moved more pixels against the design render than it fixed (pm notes).
  try {
    await document.fonts.ready;
  } catch {
    // fonts API missing: render with whatever has loaded
  }
  // Maps only (map toolbar, 2026-11-28): the live map's logic and screen, prepared before the board is built, since its
  // constructor already reads the packed storm day. A build with no map packs gets the pinned board back unchanged.
  let Logic = logic.default;
  let view = screen.default;
  if (file === "Maps") {
    const live = await import("./live-maps");
    ({ Logic, screen: view } = await live.prepareMaps(Logic, view));
  } else Logic = partGClass(Logic); // part G (2026-11-29): an Interested door stays a door status on every board
  mountBoard(root, file, Logic, view, boardProps(screen.meta, readOverrides()));
  document.documentElement.setAttribute("data-dc-mounted", "1");
}

start().catch((e: unknown) => {
  console.error(e);
  const root = document.getElementById("dc-root");
  if (root) root.textContent = "This board did not load: " + String((e as Error)?.message ?? e);
});
