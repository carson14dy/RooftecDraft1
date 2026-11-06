/**
 * Evidence modes (invariant 10, CG18). Every source and evidence row carries one. Only manual or live
 * evidence satisfies a gate (a signature, a delivery, a readiness fact); simulated evidence never does,
 * and a stage status is never evidence at all.
 */
export type CapabilityMode = "simulated" | "manual" | "live";

export const CAPABILITY_MODES: readonly CapabilityMode[] = ["simulated", "manual", "live"];

export function satisfiesGate(mode: CapabilityMode): boolean {
  return mode === "manual" || mode === "live";
}
