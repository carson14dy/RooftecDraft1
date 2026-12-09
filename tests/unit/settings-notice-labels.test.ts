import { describe, expect, it } from "vitest";

import { NOTICE_LABELS } from "../../app/pages/settings/notice-labels";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { NOTICE_KINDS } from "../../server/notifications";

// A50a: the Notifications pane words every notice kind, so no raw key reaches the page.
describe("the Notifications pane's labels", () => {
  it("has one line for every kind of the registry, and no other", () => {
    expect(Object.keys(NOTICE_LABELS).sort()).toEqual(NOTICE_KINDS.map((k) => k.key).sort());
  });
  it("words each kind as the registry does, and never as its key", () => {
    for (const k of NOTICE_KINDS) {
      expect(NOTICE_LABELS[k.key], k.key).toBe(k.label);
      expect(NOTICE_LABELS[k.key], k.key).not.toBe(k.key);
    }
  });
  it("is in both word files, so the pane reads in Español too", () => {
    const keys = Object.entries(en).filter(([, text]) => Object.values(NOTICE_LABELS).includes(text)).map(([key]) => key);
    for (const label of Object.values(NOTICE_LABELS)) {
      const key = Object.entries(en).find(([, text]) => text === label)?.[0];
      expect(key, label).toBeTruthy();
      expect((es as Record<string, string>)[key!], label).toBeTruthy();
    }
    expect(keys.length).toBeGreaterThanOrEqual(Object.keys(NOTICE_LABELS).length);
  });
});
