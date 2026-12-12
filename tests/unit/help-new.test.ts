import { describe, expect, it, vi } from "vitest";

import { makeWords } from "../../app/lib/words";
import { viewerFrom } from "../../app/lib/viewer";
import { contactFrom, makeHelpActions, mayAddLead, mayLogCall, NO_HELP, NOT_SET, SENT_LINE, sendOff, sentLine, SUPPORT_TOPICS, type HelpState } from "../../app/shell/help";
import { helpValues, keyRows } from "../../app/shell/popups/help";
import { LIVE_LOCAL, liveValues } from "../../app/shell/popups/live";
import { walkWords } from "../../app/shell/words";
import { PopupManager } from "../../app/shell/popups/manager";
import { localStore } from "../../app/shell/popups/state";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";
import { FDoc } from "../support/fake-dom";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A20c: Help sends the topic and text to POST /api/support and shows the stored contact ("Not set" when none); the shortcut switch
// turns single-key shortcuts off and on; the New menu lists what the server says the person may use, and only items that open
// something. Calls are fakes; synthetic values only.

const harness = (call: (m: string, p: string, b?: unknown) => Promise<unknown>, offline = false) => {
  let state: HelpState = NO_HELP;
  const act = makeHelpActions({ call, get: () => state, set: (p) => (state = { ...state, ...p }), offline: () => offline, clip: vi.fn() });
  return { act, get: () => state };
};

describe("Help: sending", () => {
  it("has the design's three topics, sends the api topic and the trimmed text, then shows the sent line from the stored contact", async () => {
    expect(SUPPORT_TOPICS.map((t) => t.label)).toEqual(["A question", "Something is not working", "An idea"]);
    const call = vi.fn(async (m: string, p: string) => (m === "GET" ? { supportEmail: "help@example.test", supportPhone: null } : { id: "s1", sentAt: "x" }));
    const h = harness(call);
    h.act.setTopic("broken");
    h.act.setText("  The map is blank  ");
    expect(await h.act.send()).toEqual({ ok: true });
    expect(call).toHaveBeenCalledWith("POST", "/api/support", { topic: "broken", text: "The map is blank" });
    expect(h.get()).toMatchObject({ sent: true, text: "", sending: false });
    expect(sentLine(h.get().contact)).toBe("Sent. We answer at help@example.test or Not set.");
  });

  it("does not send an empty message or offline, and keeps the text when the server refuses", async () => {
    const call = vi.fn(async () => ({}));
    const a = harness(call);
    a.act.setText("   ");
    await a.act.send();
    const b = harness(call, true);
    b.act.setText("hello");
    await b.act.send();
    expect(call).not.toHaveBeenCalled();
    expect(sendOff(true, "x")).toBe(true);
    expect(sendOff(false, " ")).toBe(true);
    expect(sendOff(false, "x")).toBe(false);
    const c = harness(async () => {
      throw new Error("down");
    });
    c.act.setText("hello");
    expect((await c.act.send()).ok).toBe(false);
    expect(c.get()).toMatchObject({ sent: false, text: "hello", sending: false });
  });

  it("reads a missing contact as not set, and copies only an address that exists", () => {
    expect(contactFrom({ supportEmail: null, supportPhone: " " })).toEqual({ email: null, phone: null });
    expect(sentLine({ email: null, phone: null })).toBe("Sent. We answer at Not set or Not set.");
    const clip = vi.fn();
    let state: HelpState = NO_HELP;
    const act = makeHelpActions({ call: async () => ({}), get: () => state, set: (p) => (state = { ...state, ...p }), offline: () => false, clip });
    act.copy();
    expect(clip).not.toHaveBeenCalled();
    state = { ...state, contact: { email: "help@example.test", phone: null } };
    act.copy();
    expect(clip).toHaveBeenCalledWith("help@example.test");
    expect(state.copied).toBe(true);
  });
});

describe("Help: the popup's values and the shortcut switch", () => {
  const m = () => new PopupManager(localStore());
  it("leaves the address empty until a contact is stored, and Send is off while empty or offline", () => {
    const v = helpValues(m(), { offline: false, keys: true, onKeys: () => undefined });
    // No stored address: the copy row's text is empty (live.css then leaves the row and its Copy button undrawn).
    expect(v).toMatchObject({ shSupForm: true, shSupSent: false, shSupAddr: "", shSupNo: true });
    const w = helpValues(m(), { help: { state: { ...NO_HELP, text: "hi", contact: { email: "help@example.test", phone: null } }, act: harness(async () => ({})).act }, offline: true, keys: true, onKeys: () => undefined });
    expect(w).toMatchObject({ shSupAddr: "help@example.test", shSupNo: true });
  });

  it("the switch turns single-key shortcuts off and on in the list", () => {
    const toggle = vi.fn();
    const on = helpValues(m(), { offline: false, keys: true, onKeys: toggle });
    expect(on).toMatchObject({ shKeysChecked: "true", shKeysWord: "On" });
    expect((on.shKeyRows as { key: string }[]).map((r) => r.key)).toEqual(["/", "T", "?", "Esc"]);
    const off = helpValues(m(), { offline: false, keys: false, onKeys: toggle });
    expect(off).toMatchObject({ shKeysChecked: "false", shKeysWord: "Off" });
    expect(keyRows(false).map((r) => r.key)).toEqual(["Esc"]);
    (off.shKeysToggle as () => void)();
    expect(toggle).toHaveBeenCalledTimes(1);
  });
});

describe("Help: the person's language", () => {
  const W = makeWords({ en, es }, rules);
  const doc = (html: string) => new FDoc(`<div data-sh-pop="HELP">${html}</div>`);
  const m = () => new PopupManager(localStore());

  it("holds the sent line's text and the word file's row together", () => {
    expect(SENT_LINE).toBe(en["app.help-sent-we-answer-at-x-or-x"]);
    expect(es["app.help-sent-we-answer-at-x-or-x"]).toBe("Enviado. Respondemos en {1} o {2}.");
    expect(NOT_SET).toBe(en["settings.not-set"]);
  });

  it("an Español member reads every Help word in Spanish: topics, sent line, copy row and its labels, the shortcut list", () => {
    const sent: HelpState = { ...NO_HELP, sent: true, copied: false, contact: { email: "help@example.test", phone: null } };
    const v = helpValues(m(), { help: { state: sent, act: harness(async () => ({})).act }, offline: false, keys: true, onKeys: () => undefined });
    const copied = helpValues(m(), { help: { state: { ...sent, copied: true }, act: harness(async () => ({})).act }, offline: false, keys: true, onKeys: () => undefined });
    const topics = (v.shSupTopics as { v: string }[]).map((t) => `<option>${t.v}</option>`).join("");
    const keys = keyRows(true).map((r) => `<li><kbd>${r.key}</kbd><span>${r.does}</span></li>`).join("");
    const html = `<select>${topics}</select><p>${v.shSupLine}</p><span>${v.shSupAddr}</span>` +
      `<button aria-label="${v.shCopyAddrAria}">${v.shCopyAddrLabel}</button><button aria-label="${copied.shCopyAddrAria}">${copied.shCopyAddrLabel}</button><ul>${keys}</ul>`;
    const d = doc(html);
    expect(walkWords(d as unknown as Document, W, "es")).toEqual(["help@example.test"]); // the address is a value, not a word
    const t = d.texts();
    expect(t).toEqual(expect.arrayContaining([
      "Una pregunta", "Algo no funciona", "Una idea",
      "Enviado. Respondemos en help@example.test o Sin definir.",
      "help@example.test", "Copiar", "Copiado",
      "Buscar", "Tareas para hoy", "Esta lista", "Cerrar un menú o ventana",
    ]));
    expect(t.join("|")).not.toMatch(/Not set|Copy|Sent\.|A question/);
  });

  it("an English member reads the words as written", () => {
    const d = doc(`<p>${sentLine({ email: "help@example.test", phone: "(605) 555-0100" })}</p>`);
    walkWords(d as unknown as Document, W, "en");
    expect(d.texts()).toEqual(["Sent. We answer at help@example.test or (605) 555-0100."]);
  });
});

describe("New menu", () => {
  const items = (may: boolean, opens: { openNewLead?: () => void; openLogCall?: () => void } = { openNewLead: vi.fn(), openLogCall: vi.fn() }) => {
    const mgr = new PopupManager(localStore());
    const v = liveValues(mgr, { viewer: viewerFrom(viewerRecord()), query: "", offline: false, keys: true, onKeys: () => undefined, local: LIVE_LOCAL, onLocal: () => undefined, act: NO_PEOPLE, mayAddLead: may, ...opens });
    return { rows: v.shNewItems as { label: string; key: string; pick: () => void }[], keys: (v.shKeyRows as { key: string }[]).map((r) => r.key) };
  };
  it("reads the server's answer for leads: Full, or the part that creates a lead", () => {
    expect(mayAddLead({ areas: [{ area: "leads", level: "full", partial: [] }] })).toBe(true);
    expect(mayAddLead({ areas: [{ area: "leads", level: "none", partial: ["lead.create"] }] })).toBe(true);
    expect(mayAddLead({ areas: [{ area: "leads", level: "read", partial: [] }] })).toBe(false);
    expect(mayAddLead({ areas: [] })).toBe(false);
    expect(mayAddLead(null)).toBe(false);
  });
  it("reads the server's own answer for Log a contact (may.logCall), never a role name", () => {
    expect(mayLogCall({ role: "estimator", may: { logCall: true }, areas: [] })).toBe(true);
    expect(mayLogCall({ role: "owner_admin", may: { logCall: false }, areas: [] })).toBe(false);
    expect(mayLogCall({ role: "owner_admin", areas: [] })).toBe(false);
    expect(mayLogCall(null)).toBe(false);
  });
  it("draws Log a contact from the opener alone: the layout hands one over only where the server says so (Sales with a stored Pipeline Full: yes; plain Sales and the General contractor: no)", () => {
    expect(items(true, { openLogCall: vi.fn() }).rows.map((r) => r.label)).toEqual(["Log a contact", "New task", "New note"]);
    expect(items(false, { openLogCall: vi.fn() }).rows.map((r) => r.label)).toEqual(["Log a contact", "New task", "New note"]);
    expect(items(true, { openNewLead: vi.fn() }).rows.map((r) => r.label)).toEqual(["New lead", "New task", "New note"]);
  });
  it("lists only items that open something: New lead and Log a contact when allowed, always New task and New note, never New appointment (P-20 is held)", () => {
    expect(items(true).rows.map((r) => r.label)).toEqual(["New lead", "Log a contact", "New task", "New note"]);
    expect(items(true, { openNewLead: vi.fn() }).rows.map((r) => r.label)).toEqual(["New lead", "New task", "New note"]);
    expect(items(false, {}).rows.map((r) => r.label)).toEqual(["New task", "New note"]);
  });
  it("New lead opens the New lead sheet and Log a contact opens Log a call, and the shortcut list names N only where it works", () => {
    const openNewLead = vi.fn();
    const openLogCall = vi.fn();
    const { rows, keys } = items(true, { openNewLead, openLogCall });
    expect(rows[0]).toMatchObject({ label: "New lead", key: "N" });
    rows[0]!.pick();
    rows[1]!.pick();
    expect(openNewLead).toHaveBeenCalledTimes(1);
    expect(openLogCall).toHaveBeenCalledTimes(1);
    expect(keys).toEqual(["/", "N", "T", "?", "Esc"]);
    expect(items(false).keys).toEqual(["/", "T", "?", "Esc"]);
  });
});
