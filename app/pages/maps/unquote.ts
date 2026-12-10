// Maps (A41b): the board draws a permit's description between quotation marks (“{{r.desc}}”). A permit with no description reads in plain words
// (NO_DESCRIPTION), so this drops that row's quotes from the board's element tree; a real description keeps them. The generated board is not edited.
// Only the spans that hold that text are rebuilt; every other element is returned as it came.
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

import { NO_DESCRIPTION } from "./values";

const QUOTES = new Set([" “", "”", "“"]);
const isBlank = (n: ReactNode) => isValidElement(n) && (n.props as { children?: unknown }).children === NO_DESCRIPTION;

export function dropBlankQuotes(node: ReactNode): ReactNode {
  if (Array.isArray(node)) {
    const out = node.map(dropBlankQuotes);
    return out.every((n, i) => n === node[i]) ? node : out;
  }
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: ReactNode }>;
  const children = el.props.children;
  if (children === undefined || children === null || typeof children !== "object") return node;
  const list = Array.isArray(children) ? children : [children];
  const kept = list.some(isBlank) ? list.flatMap((k) => (typeof k === "string" && QUOTES.has(k) ? (k.startsWith(" ") ? [" "] : []) : [k])) : list;
  const next = kept.map(dropBlankQuotes);
  const same = next.length === list.length && next.every((n, i) => n === list[i]);
  return same ? node : cloneElement(el, undefined, ...next);
}
