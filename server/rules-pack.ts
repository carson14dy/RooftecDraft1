import { RULES_PACK, type RulesPack, rulesPackCanonical, SYNTHETIC_PACK_PREFIX } from "@rooftec/domain/server";

import { sha256Hex } from "./quote-pdf";

/**
 * The rules pack the server runs with (T13, N18-5): the one on the constants page, decoded strictly, and the SHA-256 of
 * its canonical text, which each agreement freezes. Tests may pass a synthetic pack ("synthetic-" version, for example
 * with a set mail grace, CLK-6) through createApi(..., { rulesPack }); it is refused under NODE_ENV=production, as the
 * engine settings are (D9), and the server never passes one.
 */
export interface ResolvedRulesPack {
  readonly pack: RulesPack;
  readonly sha256: string;
}

export function resolveRulesPack(given: RulesPack | undefined, env: NodeJS.ProcessEnv = process.env): ResolvedRulesPack {
  if (given === undefined) return { pack: RULES_PACK, sha256: sha256Hex(rulesPackCanonical(RULES_PACK)) };
  if (env.NODE_ENV === "production") throw new Error("rulesPack is a test seam and is refused under NODE_ENV=production (D9)");
  if (!given.version.startsWith(SYNTHETIC_PACK_PREFIX)) throw new Error(`rulesPack must carry a "synthetic-" version, not "${given.version}" (D9)`);
  return { pack: given, sha256: sha256Hex(rulesPackCanonical(given)) };
}
