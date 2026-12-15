// @rooftec/domain/server: the index plus what only the server may hold. Never import this from app/: the
// constants page carries Carson's labor rates, customer prices and supplier lines, and anything app/ imports
// ships in public client bundles (FX02; tests/unit/client-bundle.test.ts).
import { CONSTANTS } from "./constants.generated";
import { RULES_PACK_DATA } from "./rules-pack.generated";
import { type RulesPack, rulesPackFromData } from "./rules-pack";

export * from "./index";
export { CONSTANTS } from "./constants.generated";
export * from "./recorded";
export { RULES_PACK_DATA } from "./rules-pack.generated";
export * from "./settings";
export * from "./sign-in-lock";
export * from "./storm-lead-score";
export { SETTINGS_LIST, type SettingsListEntry } from "./settings-list.generated";

/** The rules pack on the constants page (CLK-1 to CLK-8 as data, N18-5), decoded strictly. No synthetic pack here. */
export const RULES_PACK: RulesPack = rulesPackFromData(RULES_PACK_DATA, { allowSynthetic: false });

/** DUP-2: a point within this many metres of another property raises a duplicate warning. */
export const DUPLICATE_RADIUS_METERS = Number(CONSTANTS["DUP-2"].radiusMeters);
