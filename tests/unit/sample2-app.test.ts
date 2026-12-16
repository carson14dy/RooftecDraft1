import { describe, expect, it } from "vitest";

import { setIncludeSample, withSample } from "../../app/lib/include-sample";
import { isSampleHead, SAMPLE_NO_SEND } from "../../app/lib/sample-send";
import { sampleFailure, stepLine } from "../../app/paper/sample-job-live";

describe("sample 2 app words", () => {
  it("says a step in plain words, with no code", () => {
    expect(stepLine({ step: "household", result: "held", reason: "no_route_adds_a_second_contact" })).toBe("A second household contact: held back (the app has no way yet to add a second contact).");
    expect(stepLine({ step: "quote", result: "waiting_for_measurements" })).toBe("The quote: waiting for measurements.");
  });
  it("names the Missoula area when it is missing", () => {
    expect(sampleFailure(409, "sample_needs_missoula")).toBe("Add the Missoula area first (Settings, Areas).");
  });
  it("tells the person to remove an older sample job first", () => {
    expect(sampleFailure(409, "sample_legacy_job", "x")).toBe("Remove the old sample job first, then Add.");
  });
  it("shows the server's own words when a real record blocks Remove or sits at the sample's address", () => {
    const words = "A real job (job 1023) is on the sample property; delete or move it first.";
    expect(sampleFailure(409, "sample_purge_refused", words)).toBe(words);
    expect(sampleFailure(409, "sample_property_exists", "A property at the sample address already exists.")).toBe("A property at the sample address already exists.");
    expect(sampleFailure(500, undefined, "secret detail")).not.toContain("secret");
  });
  it("adds includeSample=1 only when ticked", () => {
    expect(withSample("/api/x")).toBe("/api/x");
    setIncludeSample(true);
    expect(withSample("/api/x")).toBe("/api/x?includeSample=1");
    expect(withSample("/api/x?a=1")).toBe("/api/x?a=1&includeSample=1");
    setIncludeSample(false);
  });
  it("reads the sample flag of a job head", () => {
    expect(isSampleHead({ sample: true })).toBe(true);
    expect(isSampleHead({})).toBe(false);
    expect(SAMPLE_NO_SEND).toBe("Sample job: nothing for a sample job leaves the app.");
  });
});
