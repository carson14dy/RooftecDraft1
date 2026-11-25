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

/** Base class the legacy logic extends: props, state, setState, forceUpdate, the lifecycle and renderVals. */
export class DCLogic {
  props: DcBag;
  state: DcBag = {};
  __host: DcHost | null = null;
  constructor(props?: DcBag) {
    this.props = props ?? {};
  }
  /** B1: the patch is merged into `this.state` at once; the callback runs after the re-render is committed. */
  setState(patch: DcBag | ((s: DcBag) => DcBag) | null, cb?: () => void): void {
    if (this.__host) this.__host.setLogicState(patch, cb);
    else this.state = mergeState(this.state, patch);
  }
  forceUpdate(cb?: () => void): void {
    this.__host?.forceUpdate(cb);
  }
  componentDidMount(): void {}
  componentDidUpdate(_prevProps: DcBag): void {}
  componentWillUnmount(): void {}
  renderVals(): DcBag {
    return {};
  }
}

export type LogicClass = new (props?: DcBag) => DCLogic;

function mergeState(state: DcBag, patch: DcBag | ((s: DcBag) => DcBag) | null): DcBag {
  const p = typeof patch === "function" ? patch(state) : patch;
  return p ? { ...state, ...p } : state;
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

/** Host component: owns one logic instance and renders the generated screen from the bag. */
export class DcHost extends Component<DcHostProps, { n: number }> {
  logic: DCLogic;
  private prevUserProps: DcBag;

  constructor(p: DcHostProps) {
    super(p);
    this.logic = new p.Logic(p.props);
    this.logic.__host = this;
    this.prevUserProps = p.props;
    this.state = { n: 0 };
  }

  /** B1: synchronous merge, then a re-render; the callback after the commit. */
  setLogicState(patch: DcBag | ((s: DcBag) => DcBag) | null, cb?: () => void): void {
    this.logic.state = mergeState(this.logic.state, patch);
    this.setState((s) => ({ n: s.n + 1 }), cb);
  }

  /** B3: the bag is the props plus renderVals(); a throw renders the template with the props only. */
  bag(): { bag: DcBag; error: unknown } {
    this.logic.props = this.props.props;
    try {
      return { bag: { ...this.props.props, ...this.logic.renderVals() }, error: null };
    } catch (e) {
      logError(this.props.file, "renderVals", e);
      return { bag: { ...this.props.props }, error: e };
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
