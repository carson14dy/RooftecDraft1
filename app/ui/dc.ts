// The bridge that runs the pinned design's logic in test builds (SPEC 4.1). Our own code, written from the
// behaviour rules in the port contract (B1 to B3, B8, rule 12). Production routes never import it; it is
// retired when the design logic in app/ui/legacy/ is gone (plan 1.3, Stage 2).
import { Component, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

export type DcBag = Record<string, any>;
export type Screen = (v: DcBag) => ReactNode;

export interface BoardMeta {
  file: string;
  title: string;
  preview: { width: number; height: number };
  layout: "office" | "project" | "bare";
  props: Record<string, { editor?: string | null; default?: unknown; options?: unknown[] } | unknown>;
}

/**
 * How a logic instance reaches the component that shows it. Kept outside the class, in a module-private
 * WeakMap, so the logic object carries only the members the design logic itself uses. (Names and shape are
 * ours, not the design tool's: SPEC 4.1 note.)
 */
interface Link {
  /** Merge a patch into the logic's state now, then ask React for a render; `done` runs after the commit. */
  merge(patch: Patch, done?: () => void): void;
  redraw(done?: () => void): void;
}
type Patch = DcBag | ((s: DcBag) => DcBag) | null;
const links = new WeakMap<DCLogic, Link>();

function mergeState(state: DcBag, patch: Patch): DcBag {
  const p = typeof patch === "function" ? patch(state) : patch;
  return p ? { ...state, ...p } : state;
}

/**
 * Base class the legacy logic extends. Its public surface is exactly what the logic calls: props, state,
 * setState, forceUpdate, the three lifecycle methods and renderVals.
 */
export class DCLogic {
  props: DcBag;
  state: DcBag = {};
  constructor(props?: DcBag) {
    this.props = props ?? {};
  }
  renderVals(): DcBag {
    return {};
  }
  componentDidMount(): void {}
  componentDidUpdate(_prevProps: DcBag): void {}
  componentWillUnmount(): void {}
  /** B1: the patch is merged into `this.state` at once; the callback runs after the re-render is committed. */
  setState(patch: Patch, cb?: () => void): void {
    const link = links.get(this);
    if (link) link.merge(patch, cb);
    else this.state = mergeState(this.state, patch);
  }
  forceUpdate(cb?: () => void): void {
    links.get(this)?.redraw(cb);
  }
}

export type LogicClass = new (props?: DcBag) => DCLogic;

/** A design link as the design writes it: `<File>.dc.html` and its fragment (the shell blocks' hr(); A4). */
export function designHref(file: string, hash: string): string {
  return `${file}.dc.html${hash}`;
}

function logError(file: string, where: string, e: unknown): void {
  console.error(`[${file}] ${where}:`, e);
}

export interface DcHostProps {
  file: string;
  Logic: LogicClass;
  screen: Screen;
  props: DcBag;
  /** Show a red line when renderVals throws (draft builds only). */
  showErrors?: boolean;
}

/**
 * Host component: owns one logic instance and renders the generated screen from the bag. It keeps no React
 * state of its own: the logic's state is the only state, and a change asks React for a render directly.
 */
export class DcHost extends Component<DcHostProps> {
  readonly logic: DCLogic;
  private prevUserProps: DcBag;

  constructor(p: DcHostProps) {
    super(p);
    this.logic = new p.Logic(p.props);
    this.prevUserProps = p.props;
    links.set(this.logic, {
      merge: (patch, done) => {
        this.logic.state = mergeState(this.logic.state, patch);
        this.forceUpdate(done);
      },
      redraw: (done) => this.forceUpdate(done),
    });
  }

  /**
   * B3: the bag is the props plus renderVals(); a throw renders the template with the props only. The bag also carries
   * the design's own link for the shared shell blocks' links (runtime.ts, hr; A4).
   */
  bag(): { bag: DcBag; error: unknown } {
    this.logic.props = this.props.props;
    try {
      return { bag: { $link: designHref, ...this.props.props, ...this.logic.renderVals() }, error: null };
    } catch (e) {
      logError(this.props.file, "renderVals", e);
      return { bag: { $link: designHref, ...this.props.props }, error: e };
    }
  }

  override render(): ReactNode {
    const { bag, error } = this.bag();
    const line =
      error && this.props.showErrors
        ? createElement("div", { style: { color: "#C81E1E", font: "12px monospace", padding: "4px 8px" } }, "renderVals: " + String((error as Error)?.message ?? error))
        : null;
    // Rule 12: the board renders inside div.sc-host[data-sc-name]; no height rule is added.
    return createElement("div", { className: "sc-host", "data-sc-name": this.props.file }, line, this.props.screen(bag));
  }

  override componentDidMount(): void {
    try {
      this.logic.componentDidMount();
    } catch (e) {
      logError(this.props.file, "componentDidMount", e);
    }
  }

  /** B2: after every commit, with the previous user props only. */
  override componentDidUpdate(): void {
    const prev = this.prevUserProps;
    this.prevUserProps = this.props.props;
    try {
      this.logic.componentDidUpdate(prev);
    } catch (e) {
      logError(this.props.file, "componentDidUpdate", e);
    }
  }

  override componentWillUnmount(): void {
    try {
      this.logic.componentWillUnmount();
    } catch (e) {
      logError(this.props.file, "componentWillUnmount", e);
    }
  }
}

/**
 * Tweak props for a board: each data-props `default`, then the draft overrides for the props the board
 * declares, then `language` for every board.
 */
export function boardProps(meta: Pick<BoardMeta, "props">, overrides: DcBag = {}): DcBag {
  const out: DcBag = {};
  for (const [k, def] of Object.entries(meta.props)) {
    if (k === "$preview") continue;
    if (def && typeof def === "object" && "default" in (def as object)) out[k] = (def as { default: unknown }).default;
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (k === "language" || k in meta.props) out[k] = v;
  }
  return out;
}

/** Mount one board into an element (draft builds). No StrictMode (B8): it would build the logic twice. */
export function mountBoard(el: HTMLElement, file: string, Logic: LogicClass, screen: Screen, props: DcBag): void {
  const root = createRoot(el);
  root.render(createElement(DcHost, { file, Logic, screen, props, showErrors: true }));
}
