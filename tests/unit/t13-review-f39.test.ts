import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { IdentityLoadFailed } from "../../app/components/agreement/IdentityForm";

// Review F39: a failed GET /api/company shows the S49 panel with the error and a Retry, never nothing.

describe("T13 review F39: the identity panel shows a failed load", () => {
  const html = renderToStaticMarkup(createElement(IdentityLoadFailed, { message: "Server error (503)", onRetry: () => undefined }));

  it("keeps the S49 heading, shows the message as an alert, and offers Retry", () => {
    expect(html).toContain("Company identity (S49)");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Server error (503)");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Retry<\/button>/);
  });
});
