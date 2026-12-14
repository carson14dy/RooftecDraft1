// A24: the SignIn board's own module (app/paper/signin.ts) through a fake client: every state and transition, the
// words, and that a wrong password and a non-member read the same. Also the port tool's list of rewritten boards.
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error the port tool is plain JavaScript
import { REWRITTEN } from "../../tools/port/port.mjs";
import { HOLD_MS, SignInController, WORDS, viewOf, type SetPasswordResult, type SignInClient, type SignInResult, type SignInView } from "../../app/paper/signin";
import { sampleSignInClient } from "../../app/sample/signin-client";

type Bag = Record<string, any>;

function make(opts: { signIn?: SignInResult; setPassword?: SetPasswordResult; view?: SignInView; reject?: boolean } = {}) {
  const calls: string[] = [];
  const client: SignInClient = {
    signIn: async (e, p) => {
      calls.push(`signIn ${e} ${p}`);
      if (opts.reject) throw new Error("down");
      return opts.signIn ?? { kind: "wrong" };
    },
    setPassword: async (t, p) => {
      calls.push(`setPassword ${t} ${p}`);
      return opts.setPassword ?? { kind: "ok", go: "next" };
    },
  };
  const env = { go: vi.fn(), view: vi.fn(), focus: vi.fn(), entered: vi.fn() };
  let c!: SignInController;
  const o = { client, env, view: opts.view ?? "signin", token: "tok", onChange: () => {} };
  c = new SignInController(o);
  const bag = (): Bag => c.bag();
  const type = (k: string, value: string) => bag()[k]({ target: { value } });
  return { c, calls, env, bag, type };
}

const settle = async () => {
  await vi.advanceTimersByTimeAsync(5);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the SignIn bag", () => {
  it("reads the view and the closed-form defaults", () => {
    const { bag } = make();
    const b = bag();
    expect(b.pgS).toEqual({ signin: true, invite: false, ended: false });
    expect(b.pgErr).toEqual({ show: false, text: "" });
    expect(b.pgSignLabel).toBe("Sign in");
    expect(b.pgPwType).toBe("password");
    expect(b.pgShowLabel).toBe("Show");
    expect(b.pgFresh).toBe(true);
    expect(b.shPageOk).toBe(true);
    expect(b.shPageDenied).toBe(false);
    expect(b.pgChecks.map((c: Bag) => c.word)).toEqual(["Not met", "Not met"]);
  });

  it("names the three views from a design hash", () => {
    expect(viewOf("")).toBe("signin");
    expect(viewOf("#state=invite")).toBe("invite");
    expect(viewOf("#state=ended")).toBe("ended");
    expect(viewOf("#state=other")).toBe("signin");
    expect(make({ view: "ended" }).bag().pgS.ended).toBe(true);
  });

  it("shows and hides the password", () => {
    const { bag } = make();
    bag().pgShowPw();
    expect(bag().pgPwType).toBe("text");
    expect(bag().pgShowLabel).toBe("Hide");
    expect(bag().pgShowAria).toBe("Hide password");
  });
});

describe("sign in", () => {
  it("asks for both fields and marks the empty ones", () => {
    const { bag, type, calls } = make();
    type("pgInEm", "a@b.c");
    bag().pgSignIn();
    expect(bag().pgErr).toEqual({ show: true, text: "Enter your email and password." });
    expect(bag().pgBad).toMatchObject({ em: null, pw: "true" });
    expect(calls).toEqual([]);
    type("pgInPw", "x");
    expect(bag().pgErr.show).toBe(false);
  });

  it("sends the email trimmed and lowered, shows busy, then goes where the client says", async () => {
    const { bag, type, calls, env } = make({ signIn: { kind: "ok", go: "Survey2-Crew.dc.html" } });
    type("pgInEm", "  A@B.C ");
    type("pgInPw", "secret-pass");
    bag().pgSignIn();
    expect(bag().pgSignLabel).toBe("Signing in…");
    expect(bag().pgSignOff).toBe(true);
    expect(bag().pgBusyAria).toBe("true");
    bag().pgSignIn();
    await settle();
    expect(calls).toEqual(["signIn a@b.c secret-pass"]);
    expect(bag().pgGoHref).toBe("Survey2-Crew.dc.html");
    await vi.advanceTimersByTimeAsync(40);
    expect(env.go).toHaveBeenCalledWith("Survey2-Crew.dc.html");
  });

  it("Enter in the field presses the button", async () => {
    const { bag, type, calls } = make();
    type("pgInEm", "a@b.c");
    type("pgInPw", "secret-pass");
    const prevent = vi.fn();
    bag().pgEnterSign({ key: "Enter", preventDefault: prevent });
    expect(prevent).toHaveBeenCalled();
    await settle();
    expect(calls).toHaveLength(1);
  });

  it("a wrong password and a non-member read the same", async () => {
    const a = make({ signIn: { kind: "wrong" } });
    a.type("pgInEm", "member@x.y");
    a.type("pgInPw", "wrong-pass");
    a.bag().pgSignIn();
    await settle();
    const b = make({ signIn: { kind: "wrong" } });
    b.type("pgInEm", "nobody@x.y");
    b.type("pgInPw", "whatever1");
    b.bag().pgSignIn();
    await settle();
    expect(a.bag().pgErr).toEqual(b.bag().pgErr);
    expect(a.bag().pgErr.text).toBe(WORDS.wrong);
    expect(a.bag().pgSignOff).toBe(false);
    await vi.advanceTimersByTimeAsync(5);
    expect(a.env.focus).toHaveBeenCalledWith("pg-err");
  });

  it("access ended opens its own view and clears the password", async () => {
    const { bag, type, env } = make({ signIn: { kind: "ended" } });
    type("pgInEm", "a@b.c");
    type("pgInPw", "secret-pass");
    bag().pgSignIn();
    await settle();
    expect(env.view).toHaveBeenCalledWith("ended");
    expect(bag().pgPw).toBe("");
    expect(bag().pgSignOff).toBe(false);
  });

  it("limited holds the button for a few seconds, then lets go", async () => {
    const { bag, type, calls } = make({ signIn: { kind: "limited" } });
    type("pgInEm", "a@b.c");
    type("pgInPw", "secret-pass");
    bag().pgSignIn();
    await settle();
    expect(bag().pgErr.text).toBe("Too many tries. Wait a few seconds.");
    expect(bag().pgSignOff).toBe(true);
    bag().pgSignIn();
    await settle();
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(HOLD_MS);
    expect(bag().pgSignOff).toBe(false);
    expect(bag().pgErr.show).toBe(false);
  });

  it("an unavailable server says so and frees the button", async () => {
    for (const m of [make({ signIn: { kind: "unavailable" } }), make({ reject: true })]) {
      m.type("pgInEm", "a@b.c");
      m.type("pgInPw", "secret-pass");
      m.bag().pgSignIn();
      await settle();
      expect(m.bag().pgErr.text).toBe(WORDS.unavailable);
      expect(m.bag().pgSignOff).toBe(false);
    }
  });
});

describe("set a password", () => {
  it("checks the length, then the match, naming the field", () => {
    const { bag, type, calls } = make({ view: "invite" });
    type("pgInN1", "abc");
    bag().pgSave();
    expect(bag().pgErr.text).toBe("Use 8 or more characters.");
    expect(bag().pgBad.n1).toBe("true");
    type("pgInN1", "roofing-2026");
    type("pgInN2", "roofing-2027");
    bag().pgSave();
    expect(bag().pgErr.text).toBe("The two passwords differ. Type the same password twice.");
    expect(bag().pgBad).toMatchObject({ n1: null, n2: "true" });
    expect(calls).toEqual([]);
    expect(bag().pgChecks.map((c: Bag) => c.met)).toEqual([true, false]);
  });

  it("saves with the token, shows Saved, then moves on", async () => {
    const { bag, type, calls, env } = make({ view: "invite", setPassword: { kind: "ok", go: "Artboard-brj7.dc.html" } });
    type("pgInN1", "roofing-2026");
    type("pgInN2", "roofing-2026");
    bag().pgSave();
    expect(bag().pgSaveLabel).toBe("Saving…");
    expect(bag().pgSaveOff).toBe(true);
    await settle();
    expect(calls).toEqual(["setPassword tok roofing-2026"]);
    expect(bag().pgSaved).toBe(true);
    expect(bag().pgSaveLabel).toBe("Saved");
    expect(env.go).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(800);
    expect(env.go).toHaveBeenCalledWith("Artboard-brj7.dc.html");
  });

  it("a used or expired link opens the old-invite view, from the server or the button", async () => {
    const m = make({ view: "invite", setPassword: { kind: "used-or-expired" } });
    m.type("pgInN1", "roofing-2026");
    m.type("pgInN2", "roofing-2026");
    m.bag().pgSave();
    await settle();
    expect(m.bag()).toMatchObject({ pgOld: true, pgFresh: false, pgSaveOff: false, pgN1: "" });
    const b = make({ view: "invite" });
    b.bag().pgOldGo();
    expect(b.bag().pgOld).toBe(true);
  });

  it("an unavailable server leaves the form to try again", async () => {
    const { bag, type } = make({ view: "invite", setPassword: { kind: "unavailable" } });
    type("pgInN1", "roofing-2026");
    type("pgInN2", "roofing-2026");
    bag().pgSave();
    await settle();
    expect(bag().pgErr.text).toBe(WORDS.saveUnavailable);
    expect(bag().pgSaveOff).toBe(false);
    expect(bag().pgN1).toBe("roofing-2026");
  });
});

describe("a new view starts clean", () => {
  it("clears refusals and the passwords, keeps the email, and drops an answer in flight", async () => {
    const { c, bag, type, env } = make({ signIn: { kind: "ok", go: "x" } });
    type("pgInEm", "a@b.c");
    type("pgInPw", "secret-pass");
    bag().pgSignIn();
    c.show("invite");
    await vi.advanceTimersByTimeAsync(100);
    expect(env.go).not.toHaveBeenCalled();
    expect(env.entered).toHaveBeenCalled();
    expect(bag().pgS.invite).toBe(true);
    expect(bag().pgEm).toBe("a@b.c");
    expect(bag().pgSignOff).toBe(false);
  });
});

describe("the sample client", () => {
  it("answers like the design: members with 8 or more characters, five wrong tries lock", async () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
    const client = sampleSignInClient();
    const run = async (e: string, p: string) => {
      const r = client.signIn(e, p);
      await vi.advanceTimersByTimeAsync(600);
      return r;
    };
    const kinds: string[] = [];
    for (let i = 0; i < 5; i++) kinds.push((await run("nobody@example.com", "whatever1")).kind);
    expect(kinds).toEqual(["wrong", "wrong", "wrong", "wrong", "limited"]);
    vi.unstubAllGlobals();
  });
});

describe("the module stays clean", () => {
  const src = readFileSync("app/paper/signin.ts", "utf8");
  it("names no sample person and imports no fixture", () => {
    for (const word of ["fixtures", "registry", "PEOPLE", "jaran", "@example", "sample/"]) expect(src.includes(word), word).toBe(false);
    expect(src).not.toMatch(/\b(localStorage|document\.|window\.|location\.)/);
  });
});

describe("the port tool's rewritten list", () => {
  it("names SignIn, cites A24, and its legacy logic is gone", () => {
    expect(REWRITTEN).toEqual({ SignIn: "A24", Settings: "A50b", "Project-Production": "A36b", "Project-Agreement": "logic-rewrite-agreement", Document: "logic-rewrite-document", TeamHub: "logic-move-team", "TeamHub-Customers": "logic-move-team", CustomerDrawer: "logic-move-team", "Survey2-Project": "logic-move-overview-lead-measure", "Project-Lead": "logic-move-overview-lead-measure", "Project-Measure": "logic-move-overview-lead-measure", "Project-Materials": "logic-move-materials-closeout", "Project-Closeout": "logic-move-materials-closeout", "Survey2-Quote": "logic-move-quote-payments-pricebook", "Project-Payments": "logic-move-quote-payments-pricebook", "Pricebook": "logic-move-quote-payments-pricebook", Canvass: "logic-move-canvass", "Canvass-Phone": "logic-move-canvass", "Artboard-brj7": "logic-move-dash", Pipeline: "logic-move-dash", Reports: "logic-move-dash", Tools: "logic-move-tools", Index: "logic-move-tools", "Customer-Link": "logic-move-tools" });
    expect(existsSync("app/ui/legacy/SignIn.logic.ts")).toBe(false);
  });
});
