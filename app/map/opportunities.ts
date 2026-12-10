/**
 * Storm opportunity leads (Carson, 2026-11-29, decision register part G). The pure rule moved to
 * packages/domain/src/opportunities.ts (A42a-2) so the server runs the same code as the draft; this module re-exports it
 * under its old names, so the map, the draft and their tests are unchanged.
 */
export {
  dayCountLine,
  distanceWords,
  groupOpportunities,
  groupTitle,
  inBounds,
  jobStormNote,
  kmWords,
  leftOutLines,
  mergeOpportunities,
  OPPORTUNITY_CAUTION,
  OPPORTUNITY_NO_ADDRESS,
  OPPORTUNITY_PRECISION,
  OPPORTUNITY_RULE,
  OPPORTUNITY_WHAT,
  opportunityLine,
  qualifyingReports,
  reasonLine,
  reasonName,
  reasonWords,
  stormOpportunities,
  unknownLines,
} from "@rooftec/domain";
export type {
  OpenJobNote,
  OpportunityGroup,
  OpportunityInput,
  OpportunityReason,
  OpportunityRule,
  StormOpportunity,
  StormOpportunityDay,
} from "@rooftec/domain";
