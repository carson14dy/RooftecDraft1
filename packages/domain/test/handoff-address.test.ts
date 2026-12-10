import { describe, expect, it } from "vitest";

import { handoffLabel, handoffUri } from "../src";

// A34: the one builder of the sms: and mailto: addresses, shared by the server's handoff and the screens. Synthetic values only.

describe("handoffUri", () => {
  it("builds an sms: link with the message encoded", () => {
    expect(handoffUri({ channel: "sms_carson_phone", recipient: "6055550123", message: "Hi & bye: 100% #1" })).toBe(`sms:6055550123?body=${encodeURIComponent("Hi & bye: 100% #1")}`);
  });

  it("builds a mailto: link with an encoded subject and body", () => {
    expect(handoffUri({ channel: "email_carson_mailbox", recipient: "pat@example.test", subject: "Co: your invoice", message: "Line one\nLine two" })).toBe(
      `mailto:pat@example.test?subject=${encodeURIComponent("Co: your invoice")}&body=${encodeURIComponent("Line one\nLine two")}`,
    );
  });

  it("builds nothing for a hand-over in person", () => {
    expect(handoffUri({ channel: "in_person", recipient: "-", message: "x" })).toBeNull();
  });
});

describe("handoffLabel", () => {
  it("names the app each link opens", () => {
    expect(handoffLabel("sms:6055550123?body=x")).toBe("Open in Messages");
    expect(handoffLabel("mailto:pat@example.test?subject=s&body=x")).toBe("Open in Mail");
  });
});
