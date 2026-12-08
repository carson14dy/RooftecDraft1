import { parseFragment } from "parse5";

// A small stand-in for the browser's document, enough for the shell's word walk (app/shell/words.ts) to run in the unit
// tests: markup from renderToStaticMarkup is parsed with parse5 into nodes with the few members the walk reads. Only what
// the walk uses is here: text and element nodes, attributes, classList.contains, contains(), querySelectorAll for the
// simple selectors of WORD_ROOTS (tag, .class, #id, [attribute], and their joins), and createTreeWalker with the walk's filter.

export class FNode {
  parent: FEl | null = null;
  childNodes: FNode[] = [];
  constructor(readonly nodeType: number) {}
}
export class FText extends FNode {
  constructor(public nodeValue: string) {
    super(3);
  }
}
export class FEl extends FNode {
  readonly attrs = new Map<string, string>();
  constructor(readonly tagName: string) {
    super(1);
  }
  get classList() {
    const cls = (this.attrs.get("class") ?? "").split(/\s+/).filter(Boolean);
    return { contains: (c: string) => cls.includes(c) };
  }
  getAttribute(n: string): string | null {
    return this.attrs.get(n) ?? null;
  }
  setAttribute(n: string, v: string): void {
    this.attrs.set(n, v);
  }
  hasAttribute(n: string): boolean {
    return this.attrs.has(n);
  }
  contains(o: FNode): boolean {
    for (let n: FNode | null = o; n; n = n.parent) if (n === this) return true;
    return false;
  }
  *descendants(): Generator<FNode> {
    for (const k of this.childNodes) {
      yield k;
      if (k instanceof FEl) yield* k.descendants();
    }
  }
  get textContent(): string {
    return this.childNodes.map((k) => (k instanceof FText ? k.nodeValue : k instanceof FEl ? k.textContent : "")).join("");
  }
}

function convert(n: { nodeName: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: unknown[] }, parent: FEl): void {
  if (n.nodeName === "#text") {
    const t = new FText(n.value ?? "");
    t.parent = parent;
    parent.childNodes.push(t);
  } else if (n.nodeName === "#comment") {
    const c = new FNode(8);
    c.parent = parent;
    parent.childNodes.push(c);
  } else {
    const e = new FEl(n.nodeName);
    for (const a of n.attrs ?? []) e.attrs.set(a.name, a.value);
    e.parent = parent;
    parent.childNodes.push(e);
    for (const k of (n.childNodes ?? []) as (typeof n)[]) convert(k, e);
  }
}

const simple = (sel: string) => {
  const m = [...sel.matchAll(/^([a-z]*)((?:[.#][\w-]+|\[[\w-]+\])*)$/g)][0];
  if (!m) throw new Error(`fake-dom: unsupported selector ${sel}`);
  const tag = m[1] ?? "";
  const parts = [...(m[2] ?? "").matchAll(/([.#])([\w-]+)|\[([\w-]+)\]/g)];
  return (e: FEl) =>
    (!tag || e.tagName === tag) &&
    parts.every((p) => (p[1] === "." ? e.classList.contains(p[2]!) : p[1] === "#" ? e.attrs.get("id") === p[2] : e.attrs.has(p[3]!)));
};

export class FDoc {
  readonly body = new FEl("body");
  readonly documentElement = new FEl("html");
  constructor(html: string) {
    convert({ nodeName: "x", childNodes: parseFragment(html).childNodes as unknown[] }, this.body);
    // `convert` made a wrapper element for the root: its children are the fragment's nodes.
    const wrap = this.body.childNodes[0] as FEl;
    this.body.childNodes = wrap.childNodes;
    for (const k of this.body.childNodes) k.parent = this.body;
  }
  querySelectorAll(selectors: string): FEl[] {
    const tests = selectors.split(",").map((s) => simple(s.trim()));
    return [...this.body.descendants()].filter((n): n is FEl => n instanceof FEl && tests.some((t) => t(n)));
  }
  createTreeWalker(root: FEl, _show: number, filter: { acceptNode(n: FNode): number }) {
    const order: FNode[] = [root];
    const walk = (e: FEl) => {
      for (const k of e.childNodes) {
        if (k.nodeType === 8) continue;
        if (filter.acceptNode(k) === 2) continue;
        order.push(k);
        if (k instanceof FEl) walk(k);
      }
    };
    walk(root);
    let i = 0;
    return {
      get currentNode() {
        return order[i]!;
      },
      nextNode: () => order[++i] ?? null,
    };
  }
  /** Every text and attribute the walk reads, for the tests that look at what is on the page. */
  texts(): string[] {
    return [...this.body.descendants()].filter((n): n is FText => n instanceof FText).map((t) => t.nodeValue.trim()).filter(Boolean);
  }
}
