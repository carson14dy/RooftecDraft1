// Sign in, set a password, access ended (A24): the state and transitions of the generated SignIn board
// (app/ui/generated/SignIn.tsx) and the bag it reads. It replaces the design's own logic (plan 4.1, "Logic rewrite"),
// and as with the shell (app/shell/bag.ts) one module serves both builds: production feeds it a client that calls the
// server, the sample build feeds it the design's fixture client.
//
// No I/O and no sample data here: the calls go through the injected client, the page's own effects (moving to another
// address, focus, scroll) through the injected env. No attempt counter: the server enforces the limits and answers
// "limited"; this only holds the button for a few seconds so the person is not pressing into a refusal.
import type { Bag } from "../ui/runtime";

/** What the server (or the sample's fixture) answers to a sign-in. A wrong password and a non-member are both "wrong". */
export type SignInResult =
  | { kind: "ok"; go: string }
  | { kind: "wrong" }
  | { kind: "ended" }
  | { kind: "limited" }
  | { kind: "locked" }
  | { kind: "unavailable" };

export type SetPasswordResult = { kind: "ok"; go: string } | { kind: "used-or-expired" } | { kind: "unavailable" };

export interface SignInClient {
  signIn(email: string, password: string): Promise<SignInResult>;
  setPassword(token: string, password: string): Promise<SetPasswordResult>;
}

/** The three views of the board: sign in, the invite link (set a password), access ended. */
export type SignInView = "signin" | "invite" | "ended";

export const VIEWS: readonly SignInView[] = ["signin", "invite", "ended"];

/** The view a design hash names (`state=invite`), sign in when it names none. */
export function viewOf(hash: string): SignInView {
  const m = /(?:^|[#&])state=([a-z]+)/.exec(hash);
  const v = m?.[1] as SignInView | undefined;
  return v && VIEWS.includes(v) ? v : "signin";
}

/** The page's own effects, so this module touches no page. */
export interface SignInEnv {
  /** Open the page the person lands on. */
  go(href: string): void;
  /** Ask the host to show another view (the address changes with it); it then calls `show` back. */
  view(view: SignInView): void;
  /** Give an element focus (a refusal, the heading). */
  focus(id: string): void;
  /** A new view starts at the top, and the heading takes focus. */
  entered(): void;
}

/** The board's own words (the design file SignIn), and the lines the server's answers add. */
export const WORDS = {
  need: "Enter your email and password.",
  wrong: "That email and password do not match a member.",
  limited: "Too many tries. Wait a few seconds.",
  // The same sentence as the server's SIGN_IN_LOCKED message (server/sign-in-lock.ts).
  locked: "Too many tries. Sign-in is paused for a few minutes. Try again later.",
  unavailable: "Sign in is not available right now. Try again in a minute.",
  saveUnavailable: "The password was not saved. Try again in a minute.",
  short: "Use 8 or more characters.",
  differ: "The two passwords differ. Type the same password twice.",
  signIn: "Sign in",
  signingIn: "Signing in…",
  save: "Save",
  saving: "Saving…",
  saved: "Saved",
  show: "Show",
  hide: "Hide",
  showAria: "Show password",
  hideAria: "Hide password",
  met: "Met",
  notMet: "Not met",
  checkLength: "8 or more characters",
  checkMatch: "Both match",
} as const;

/** The shortest password the server takes (the set-password rule). */
export const MIN_PASSWORD = 8;
/** How long the sign-in button is held after the server says "limited". */
export const HOLD_MS = 6000;
/** How long "Saved" shows before the person moves on. */
const SAVED_MS = 700;

type Bad = { em?: boolean; pw?: boolean; n1?: boolean; n2?: boolean };

interface State {
  em: string;
  pw: string;
  show: boolean;
  err: string;
  bad: Bad;
  lock: boolean;
  busy: boolean;
  forgot: boolean;
  old: boolean;
  n1: string;
  n2: string;
  saved: boolean;
  goTo: string;
}

export interface SignInOptions {
  client: SignInClient;
  env: SignInEnv;
  view: SignInView;
  /** Where the board's hidden "Open" link points before anyone has signed in (the build's own first page). */
  href?: string;
  /** The invite link's token (the set-password view). */
  token?: string;
  /** Called after every change, so the host draws again. */
  onChange: () => void;
}

type Typed = { target?: { value?: string } };
type Key = { key?: string; preventDefault?: () => void };

export class SignInController {
  private s: State = { em: "", pw: "", show: false, err: "", bad: {}, lock: false, busy: false, forgot: false, old: false, n1: "", n2: "", saved: false, goTo: "" };
  private v: SignInView;
  /** Bumped when the view changes or the old-invite view opens: an answer that arrives after it is dropped. */
  private epoch = 0;
  private timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(private readonly o: SignInOptions) {
    this.v = o.view;
    this.s.goTo = o.href ?? "";
  }

  get view(): SignInView {
    return this.v;
  }

  private set(patch: Partial<State>): void {
    this.s = { ...this.s, ...patch };
    this.o.onChange();
  }

  private later(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  private lockTimer: ReturnType<typeof setTimeout> | null = null;

  /** The host shows another view. A new view starts clean: no refusal, no busy press; what was typed in the email field stays. */
  show(view: SignInView): void {
    if (view === this.v) return;
    this.v = view;
    this.epoch++;
    this.set({ err: "", bad: {}, busy: false, forgot: false, old: false, saved: false, n1: "", n2: "" });
    this.o.env.entered();
  }

  dispose(): void {
    this.epoch++;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.lockTimer) clearTimeout(this.lockTimer);
  }

  /** A refusal sits at the top of the card and takes focus; the form keeps what was typed. */
  private fail(text: string, bad: Bad = {}): void {
    this.set({ err: text, bad });
    this.later(() => this.o.env.focus("pg-err"), 0);
  }

  private go(href: string): void {
    this.set({ goTo: href });
    this.later(() => this.o.env.go(href), 30);
  }

  signIn(): void {
    const s = this.s;
    if (s.busy || s.lock) return;
    const email = s.em.trim().toLowerCase();
    const password = s.pw;
    if (!email || !password) {
      this.fail(WORDS.need, { em: !email, pw: !password });
      return;
    }
    const epoch = this.epoch;
    this.set({ busy: true, err: "", bad: {} });
    this.o.client.signIn(email, password).then(
      (r) => {
        if (epoch === this.epoch) this.signedIn(r);
      },
      () => {
        if (epoch === this.epoch) this.signedIn({ kind: "unavailable" });
      },
    );
  }

  private signedIn(r: SignInResult): void {
    if (r.kind === "ok") {
      this.go(r.go);
      return;
    }
    if (r.kind === "ended") {
      // Access ended has its own view: the password was right.
      this.set({ busy: false, pw: "" });
      this.o.env.view("ended");
      return;
    }
    if (r.kind === "limited" || r.kind === "locked") {
      this.set({ busy: false, lock: true });
      this.fail(r.kind === "locked" ? WORDS.locked : WORDS.limited);
      if (this.lockTimer) clearTimeout(this.lockTimer);
      this.lockTimer = setTimeout(() => this.set({ lock: false, err: "" }), HOLD_MS);
      return;
    }
    this.set({ busy: false });
    this.fail(r.kind === "wrong" ? WORDS.wrong : WORDS.unavailable);
  }

  save(): void {
    const s = this.s;
    if (s.busy) return;
    if (s.n1.length < MIN_PASSWORD) {
      this.fail(WORDS.short, { n1: true });
      return;
    }
    if (s.n1 !== s.n2) {
      this.fail(WORDS.differ, { n2: true });
      return;
    }
    const epoch = this.epoch;
    this.set({ busy: true, err: "", bad: {} });
    this.o.client.setPassword(this.o.token ?? "", s.n1).then(
      (r) => {
        if (epoch === this.epoch) this.saved(r);
      },
      () => {
        if (epoch === this.epoch) this.saved({ kind: "unavailable" });
      },
    );
  }

  private saved(r: SetPasswordResult): void {
    if (r.kind === "ok") {
      this.set({ saved: true });
      const go = r.go;
      this.later(() => this.go(go), SAVED_MS);
      return;
    }
    if (r.kind === "used-or-expired") {
      this.oldInvite();
      return;
    }
    this.set({ busy: false });
    this.fail(WORDS.saveUnavailable);
  }

  /** The used-or-expired view: "I have an old invite", or the server saying the link is spent. */
  oldInvite(): void {
    this.epoch++;
    this.set({ old: true, err: "", bad: {}, busy: false, saved: false, n1: "", n2: "" });
    this.later(() => this.o.env.focus("pg-err"), 0);
  }

  /** The bag the board reads. */
  bag(): Bag {
    const s = this.s;
    const bad = s.bad;
    // typing in the field a refusal named clears that refusal; a refusal that named no field stays until the next press
    const typed = (k: "em" | "pw" | "n1" | "n2") => (e: Typed) => {
      const value = e?.target?.value ?? "";
      const was = this.s.bad[k];
      const next = { ...this.s.bad };
      delete next[k];
      this.set({ [k]: value, bad: next, ...(was ? { err: "" } : {}) });
    };
    const enter = (fn: () => void) => (e: Key) => {
      if (e?.key === "Enter") {
        e.preventDefault?.();
        fn();
      }
    };
    const check = (text: string, met: boolean) => ({ text, met, not: !met, cls: met ? "is-met" : "", word: met ? WORDS.met : WORDS.notMet });
    return {
      pgS: { signin: this.v === "signin", invite: this.v === "invite", ended: this.v === "ended" },
      pgErr: { show: !!s.err, text: s.err },
      pgBad: { em: bad.em ? "true" : null, pw: bad.pw ? "true" : null, n1: bad.n1 ? "true" : null, n2: bad.n2 ? "true" : null },
      pgEm: s.em,
      pgPw: s.pw,
      pgN1: s.n1,
      pgN2: s.n2,
      pgInEm: typed("em"),
      pgInPw: typed("pw"),
      pgInN1: typed("n1"),
      pgInN2: typed("n2"),
      pgPwType: s.show ? "text" : "password",
      pgShowLabel: s.show ? WORDS.hide : WORDS.show,
      pgShowAria: s.show ? WORDS.hideAria : WORDS.showAria,
      pgShowPw: () => this.set({ show: !this.s.show }),
      pgSignIn: () => this.signIn(),
      pgEnterSign: enter(() => this.signIn()),
      pgSignOff: s.busy || s.lock,
      pgSignLabel: s.busy ? WORDS.signingIn : WORDS.signIn,
      pgBusyAria: s.busy ? "true" : null,
      pgForgotOn: s.forgot,
      pgForgotX: s.forgot ? "true" : "false",
      pgForgot: () => this.set({ forgot: !this.s.forgot }),
      pgOld: s.old,
      pgFresh: !s.old,
      pgOldGo: () => this.oldInvite(),
      pgChecks: [check(WORDS.checkLength, s.n1.length >= MIN_PASSWORD), check(WORDS.checkMatch, s.n1.length > 0 && s.n1 === s.n2)],
      pgSave: () => this.save(),
      pgEnterSave: enter(() => this.save()),
      pgSaveOff: s.busy,
      pgSaveLabel: s.saved ? WORDS.saved : s.busy ? WORDS.saving : WORDS.save,
      pgSaved: s.saved,
      pgGoHref: s.goTo,
      // The page is open to everyone (nobody is signed in on it): the frame's permission gate never closes it.
      shPageOk: true,
      shPageDenied: false,
      shSideCls: "",
    };
  }
}
