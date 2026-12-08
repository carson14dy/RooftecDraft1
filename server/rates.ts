import { CONSTANTS, CONSTANTS_VERSION, type ConstantsInput } from "@rooftec/domain/server";

/**
 * Carson's recorded labor and selling rates, as the constants page holds them (constants.md), or as a company's effective
 * constants hold them (A18: a custom price in the first place, then the signed one). Money in dollars as text, exactly as
 * recorded; null means unset and shows as unknown. Owner/Admin only: Crew sees no price through any route (FX02).
 */
export const ratesOf = (c: ConstantsInput = CONSTANTS) => ({
  constantsVersion: CONSTANTS_VERSION,
  laborPerSquare: c["LAB-1"],
  pitchThreshold: c["LAB-2"],
  laborAddOnPerSquare: c["LAB-3"],
  firstBandUpper: c["LAB-4"],
  baseCashPerSquare: c["PRC-1"],
  baseInsurancePerSquare: c["PRC-2"],
  pitchAddOnPerSquare: c["PRC-3"],
});

export const RECORDED_RATES = ratesOf();
