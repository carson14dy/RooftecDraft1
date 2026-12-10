import { parseFragment } from "parse5";

// A small CSS selector matcher over parse5's tree, for the tests that prove a style rule or a DOM hide finds the element it is
// meant for by its place in the markup (live.css, the Tools page). It reads what those rules use: tag, .class, #id, [attr],
// [attr="value"], :first-child, :nth-child(n), the child combinator ">" and the descendant combinator (a space), and a comma list.

export interface MEl {
  nodeName: string;
  attrs: { name: string; value: string }[];
  childNodes: MEl[];
  parentNode: MEl | null;
}

export const attr = (e: MEl, name: string): string | null => e.attrs.find((a) => a.name === name)?.value ?? null;
export const parseHtml = (html: string): MEl => parseFragment(html) as unknown as MEl;
const isEl = (n: MEl) => typeof n.nodeName === "string" && !n.nodeName.startsWith("#");

function* walk(n: MEl): Generator<MEl> {
  for (const k of n.childNodes ?? []) {
    if (!isEl(k)) continue;
    yield k;
    yield* walk(k);
  }
}

const compoundOf = (c: string) => {
  const tag = /^[a-z][a-z0-9-]*/i.exec(c)?.[0];
  const rest = tag ? c.slice(tag.length) : c;
  const parts = [...rest.matchAll(/\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]|:first-child|:nth-child\((\d+)\)/g)];
  if (parts.map((p) => p[0]).join("") !== rest) throw new Error(`mini-select: unsupported selector part "${c}"`);
  return (e: MEl): boolean => {
    if (tag && e.nodeName !== tag.toLowerCase()) return false;
    const at = e.parentNode ? e.parentNode.childNodes.filter(isEl).indexOf(e) + 1 : 1;
    return parts.every((p) => {
      if (p[1]) return (attr(e, "class") ?? "").split(/\s+/).includes(p[1]);
      if (p[2]) return attr(e, "id") === p[2];
      if (p[3]) return p[4] === undefined ? attr(e, p[3]) !== null : attr(e, p[3]) === p[4];
      if (p[0] === ":first-child") return at === 1;
      return at === Number(p[5]);
    });
  };
};

function complexOf(sel: string) {
  const tokens = sel.trim().replace(/\s*>\s*/g, " > ").split(/\s+/);
  const steps: { test: (e: MEl) => boolean; via: " " | ">" }[] = [];
  let via: " " | ">" = " ";
  for (const t of tokens) {
    if (t === ">") via = ">";
    else {
      steps.push({ test: compoundOf(t), via });
      via = " ";
    }
  }
  // `via` of step i joins it to step i - 1.
  const at = (e: MEl, i: number): boolean => {
    const s = steps[i]!;
    if (!s.test(e)) return false;
    if (i === 0) return true;
    if (s.via === ">") return !!e.parentNode && isEl(e.parentNode) && at(e.parentNode, i - 1);
    for (let p = e.parentNode; p && isEl(p); p = p.parentNode) if (at(p, i - 1)) return true;
    return false;
  };
  return (e: MEl) => at(e, steps.length - 1);
}

/** Every element under `root` that any selector of the comma list matches. */
export function selectAll(root: MEl, selectors: string): MEl[] {
  const tests = selectors.split(",").map(complexOf);
  return [...walk(root)].filter((e) => tests.some((t) => t(e)));
}
