// Splits the canvas crawl across the canvas job's parallel shards (ci-shard brief). Pure: no runtime imports, so the
// spec, the config and scripts/ci-shards.mjs (Node's own type stripping) can all load it.
//
// CANVAS_GATE_SHARD=k/N: this process crawls shard k of N (k from 1). Unset or empty: every page and the popup suite, as
// before. A malformed value throws, so a typo in the workflow cannot silently crawl everything or nothing.
import type { GatePage } from "./run";

export type Shard = { index: number; total: number };

/** A page crawled at depth full costs about ten times a page at depth top (pages.ts: 7.4 minutes against 0.1 to 2.6). */
export const WEIGHT_FULL = 10;
export const WEIGHT_TOP = 1;

/** "k/N" with 1 <= k <= N; null when unset or empty; anything else throws. */
export function parseShard(v: string | undefined): Shard | null {
  if (v === undefined || v === "") return null;
  const m = /^(\d+)\/(\d+)$/.exec(v);
  if (!m) throw new Error(`CANVAS_GATE_SHARD must look like "2/4", got "${v}"`);
  const index = Number(m[1]);
  const total = Number(m[2]);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total) || total < 1 || index < 1 || index > total) {
    throw new Error(`CANVAS_GATE_SHARD "${v}": the shard number must be from 1 to the shard count`);
  }
  return { index, total };
}

/**
 * The pages of one shard: largest first (longest processing time), each onto the least-loaded shard, ties to the lowest
 * shard index; inside a shard the pages keep their order in `pages`. A null shard is every page.
 */
export function shardPages<T extends Pick<GatePage, "depth">>(pages: readonly T[], shard: Shard | null): T[] {
  if (shard === null) return [...pages];
  const weight = (p: T) => (p.depth === "top" ? WEIGHT_TOP : WEIGHT_FULL);
  const order = pages.map((_, i) => i).sort((a, b) => weight(pages[b]!) - weight(pages[a]!) || a - b);
  const load = Array<number>(shard.total).fill(0);
  const owner = Array<number>(pages.length).fill(0);
  for (const i of order) {
    let best = 0;
    for (let s = 1; s < shard.total; s++) if (load[s]! < load[best]!) best = s;
    load[best]! += weight(pages[i]!);
    owner[i] = best;
  }
  return pages.filter((_, i) => owner[i] === shard.index - 1);
}

/** The popup suite (a5-popups.spec.ts) runs once: unsharded, or in the last shard. */
export const runsPopupSuite = (shard: Shard | null): boolean => shard === null || shard.index === shard.total;

/** The title of a page's describe block; the spec and its tests use the same text. */
export const pageTitle = (gp: Pick<GatePage, "board" | "path" | "view">): string => `${gp.board} at ${gp.path} (${gp.view ?? "owner"})`;
