import { CONSTANTS, CONSTANTS_VERSION } from "@rooftec/domain/server";

/**
 * Carson's recorded labor and selling rates, as the constants page holds them (constants.md).
 * Money in dollars as text, exactly as recorded; null means unset and shows as unknown. Owner/Admin only:
 * Crew sees no price through any route (FX02).
 */
export const RECORDED_RATES = {
  constantsVersion: CONSTANTS_VERSION,
  laborPerSquare: CONSTANTS["LAB-1"],
  pitchThreshold: CONSTANTS["LAB-2"],
  laborAddOnPerSquare: CONSTANTS["LAB-3"],
  firstBandUpper: CONSTANTS["LAB-4"],
  baseCashPerSquare: CONSTANTS["PRC-1"],
  baseInsurancePerSquare: CONSTANTS["PRC-2"],
  pitchAddOnPerSquare: CONSTANTS["PRC-3"],
} as const;
