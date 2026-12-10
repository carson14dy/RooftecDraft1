// @rooftec/domain: pure money, pitch, quantity and pricing-mode code. No I/O.
//
// app/ imports this index, so everything it reaches ships in public client bundles. It never reaches the full
// constants page (Carson's rates, customer prices, supplier lines): those, recorded.ts and settingsFromConstants()
// are exported from @rooftec/domain/server only (FX02; tests/unit/client-bundle.test.ts). The same holds for the
// rules pack's data (rules-pack.generated.ts, RULES_PACK): this index carries only its decoder and the pure clock
// arithmetic, which hold no data of their own.
export { CONSTANTS_VERSION } from "./constants.client.generated";
export * from "./agreement";
export * from "./agreement-gate";
export * from "./agreement-document";
export * from "./business-minutes";
export * from "./buildings";
export * from "./canonical";
export * from "./canvass";
export * from "./change-impact";
export * from "./change-order";
export * from "./change-order-document";
export * from "./clocks";
export * from "./closeout";
export * from "./company-identity";
export * from "./closeout-document";
export * from "./commission";
export * from "./costs";
export * from "./csv";
export * from "./crew";
export * from "./customers";
export * from "./delivery";
export * from "./document-kinds";
export * from "./document-template";
export * from "./document-templates.generated";
export * from "./draft";
export * from "./evidence";
export * from "./inspection";
export * from "./internal-figure";
export * from "./labels";
export * from "./labor";
export * from "./leads";
export * from "./lien";
export * from "./map-drawer";
export * from "./map-layers";
export * from "./materials";
export * from "./measurement";
export * from "./payment-document";
export * from "./payment-events";
export * from "./payment-reminder";
export * from "./payments";
export * from "./permit";
export * from "./permit-match";
export * from "./permit-tag";
export * from "./photos";
export * from "./pitch";
export * from "./pricebook";
export * from "./price-import";
export * from "./pricing";
export * from "./project-summary";
export * from "./quantity";
export * from "./quote";
export * from "./quote-changes";
export * from "./quote-compare";
export * from "./quote-document";
export * from "./readiness";
export * from "./recipe";
export * from "./roof-age";
export * from "./rules-pack";
export type { ConstantsInput, EngineSettings, PaymentSettings } from "./settings";
export * from "./slope";
export * from "./moves";
export * from "./opportunities";
export * from "./steps";
export * from "./task-groups";
export * from "./quick-task";
export * from "./storm";
export * from "./studio-intake";
export * from "./units";
export * from "./unknown";
export * from "./warnings";
export * from "./work-order";
export * from "./access";
