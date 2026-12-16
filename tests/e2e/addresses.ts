// Every end-to-end spec signs in under fake client addresses of its own. The app keys Better Auth's sign-in rate limit
// (three tries per address in ten seconds) on X-Forwarded-For, as behind Caddy, and the spec files run side by side
// against one server. Each spec once picked its own second octet by hand and a random last octet; seven specs shared
// 10.97, so two of them drawing the same last octet shared one bucket and a sign-in got 429 (tests/e2e/a29-lead.spec.ts
// on PR 203). Here each spec listed below owns 10.<its place>.*.*, so no two specs can ever share an address.
// tests/unit/e2e-addresses.test.ts fails when a spec sends a client address that does not come from here, or is missing
// from the list.

// Spec file names without ".spec.ts". A new spec that signs in adds its name here; the order is free.
export const SPECS = [
  "a21-tools",
  "a22-calendar",
  "a23-tools",
  "a25a-dashboard",
  "a25b-dashboard",
  "a60e-area-label",
  "a26-dashboard",
  "a27a-pipeline",
  "a27b-pipeline",
  "a28-project",
  "a29-lead",
  "a30-measure",
  "a31a-quote",
  "a32-document",
  "a33c-agreement",
  "a33d-agreement",
  "a34c-payments",
  "a35a-materials",
  "a36a-1-production",
  "a36b-change-orders",
  "a36b-hidden-apply",
  "a37-closeout",
  "sample-walk-back",
  "a4-office-links",
  "a41-maps",
  "a42-canvass",
  "a42c-canvass-phone",
  "a43-pricebook",
  "a43b-suppliers",
  "a45-customers",
  "a47-index",
  "a48b-reports",
  "a49-settings",
  "a50-settings",
  "a50b-language-switch",
  "a50b-notices",
  "a50b-settings-live",
  "debug-error-words",
  "debug-session-switch",
  "design-cream-1",
  "design-cream-3",
  "design-cream-4",
  "design-cream-5",
  "design-cream-7",
  "design-cream-8",
  "design-cream-review-R1",
  "design-cream-review-R2",
  "design-cream-review-R3",
  "design-cream-review-R4",
  "design-cream-review-lead",
  "design-cream-shell",
  "f12-wiring",
  "legal1-warn-acknowledge",
  "mx2-map",
  "mx4-canvass",
  "owner6-late-cancellation",
  "pwa-launch",
  "studio-intake",
  "t11-measurements",
  "t12-quote",
  "t12-review",
  "t13-agreement",
  "t6-property",
  "t8-photos",
  "t9-export",
  "a36a-2-permit-site",
  "a60a-areas",
  "a60b-area",
  "a60c-area-clocks",
  "a60d-area-sources",
  "a60e-area-storms",
  "owner9-sign-in-lockout",
  "sample-walk-front",
  "sample2-missoula-job",
  "sample7-bundle",
] as const;

export type Spec = (typeof SPECS)[number];

// The last octet changes from one run to the next, so a run against a reused local server (reuseExistingServer) does not
// meet the buckets an earlier run filled.
const RUN = 1 + Math.floor(Math.random() * 250);

/** The spec's n-th client address: 10.<1 + the spec's place in SPECS>.<n>.<RUN>. */
export function clientAddress(spec: Spec, n: number): string {
  const place = SPECS.indexOf(spec);
  if (place < 0) throw new Error(`tests/e2e/addresses.ts: "${spec}" is not in SPECS`);
  if (place > 253) throw new Error("tests/e2e/addresses.ts: more than 254 specs; give the list a second first octet");
  if (!Number.isInteger(n) || n < 0 || n > 255) throw new Error(`tests/e2e/addresses.ts: n must be 0-255, got ${n}`);
  return `10.${1 + place}.${n}.${RUN}`;
}

/** The headers that put a request under the spec's n-th client address. */
export function clientFor(spec: Spec): (n: number) => { "x-forwarded-for": string } {
  return (n) => ({ "x-forwarded-for": clientAddress(spec, n) });
}
