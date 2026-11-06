// @rooftec/domain/server: the index plus what only the server may hold. Never import this from app/: the
// constants page carries Carson's labor rates, customer prices and supplier lines, and anything app/ imports
// ships in public client bundles (FX02; tests/unit/client-bundle.test.ts).
import { CONSTANTS } from "./constants.generated";

export * from "./index";
export { CONSTANTS } from "./constants.generated";
export * from "./recorded";
export * from "./settings";

/** DUP-2: a point within this many metres of another property raises a duplicate warning. */
export const DUPLICATE_RADIUS_METERS = Number(CONSTANTS["DUP-2"].radiusMeters);
