import { describe, expect, it } from "vitest";

import { handoffLabel, handoffUri, isSafeHandoffRecipient } from "../src";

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

  it("trims the recipient before it goes into the link", () => {
    expect(handoffUri({ channel: "email_carson_mailbox", recipient: " pat+job@example.test ", subject: "s", message: "m" })).toBe("mailto:pat+job@example.test?subject=s&body=m");
  });

  it.each(["o'brien@example.com", "first.last+tag@sub.example.co"])("accepts the legitimate address %j and builds a mailto: link", (recipient) => {
    expect(isSafeHandoffRecipient("email_carson_mailbox", recipient)).toBe(true);
    expect(handoffUri({ channel: "email_carson_mailbox", recipient, subject: "s", message: "m" })).toBe(`mailto:${recipient}?subject=s&body=m`);
  });

  // A34 review: a recipient that could add a recipient, a header or a body in the sender's app builds no link at all.
  const HOSTILE_EMAILS = [
    "a@b.com?bcc=x@y.z",
    "a@b.com&cc=x@y.z",
    "a@b.com,x@y.z",
    "a@b.com;x@y.z",
    "a@b.com#frag",
    "a@b.com\nbcc: x@y.z",
    "a@b.com%0Abcc=x@y.z",
    "a%0Ab@b.com",
    "a b@b.com",
    "a@b.com?subject=hi",
    "<a@b.com>",
    "a@@b.com",
    "a@b",
    "a@b.com\u0000",
    "a@bücher.example",
    "o'brien@exämple.com",
    "",
  ];
  it.each(HOSTILE_EMAILS)("builds no mailto: link for the address %j", (recipient) => {
    expect(isSafeHandoffRecipient("email_carson_mailbox", recipient)).toBe(false);
    expect(handoffUri({ channel: "email_carson_mailbox", recipient, subject: "s", message: "m" })).toBeNull();
  });

  it.each(["6055550123?body=x", "6055550123&x=1", "6055550123,6055550124", "6055550123#1", "60555\n50123", "6055550123%0A", "abc", ""])("builds no sms: link for the number %j", (recipient) => {
    expect(handoffUri({ channel: "sms_carson_phone", recipient, message: "m" })).toBeNull();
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
