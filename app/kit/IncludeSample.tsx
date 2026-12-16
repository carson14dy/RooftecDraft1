// Sample 2: the "Include sample job" box beside an export or a total. Off at every visit.
import { useState } from "react";

import { includeSampleOn, setIncludeSample } from "../lib/include-sample";

export const INCLUDE_SAMPLE = "Include sample job";

export function IncludeSample({ onChange }: { onChange?: (on: boolean) => void }) {
  const [on, set] = useState(includeSampleOn());
  return (
    <label data-testid="include-sample" style={{ display: "inline-flex", gap: 6, alignItems: "center", margin: "8px 24px" }}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setIncludeSample(e.target.checked);
          set(e.target.checked);
          onChange?.(e.target.checked);
        }}
      />
      {INCLUDE_SAMPLE}
    </label>
  );
}
