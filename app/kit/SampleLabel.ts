// Sample 2: the SAMPLE label on a sample job's frame, Index row, pipeline card and map drawer. A real job draws nothing.
import { createElement, type ReactNode } from "react";

export const SAMPLE_WORD = "SAMPLE";

export function SampleLabel(): ReactNode {
  return createElement("span", { "data-testid": "sample-label", style: { display: "inline-block", margin: "2px 0", padding: "0 6px", border: "1px solid currentColor", borderRadius: 4, fontSize: 11, fontWeight: 700, letterSpacing: 0.5 } }, SAMPLE_WORD);
}
