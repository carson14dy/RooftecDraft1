// The sample build's sign-in (A24): the design's own fixture behaviour behind the production module's client interface
// (app/paper/signin.ts), so the sample build draws the same pixels. It reproduces the design's logic (the retired
// app/ui/legacy/SignIn.logic.ts): a member is an email in the fixture people, any password of 8 or more characters
// opens it, the answer comes 600 ms after the press, a person whose access ended gets their own view, and the fifth
// wrong try holds the button. The lockout counter lives here only; the real server enforces its own limits.
// Test builds only; the production app never imports app/sample/.
import { PEOPLE, gone, VIEWERS, storeSet, storeGet, viewAsSet } from "../../fixtures/canvas/registry";
import { SignInController, viewOf, type SetPasswordResult, type SignInClient, type SignInEnv, type SignInResult, type SignInView } from "../paper/signin";
import { DCLogic } from "../ui/dc";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

const DASHBOARD = "Artboard-brj7.dc.html";
const CREW = "Survey2-Crew.dc.html";

/** Five wrong tries in a row hold the button (the design's lockout). */
const TRIES = 5;

export function sampleSignInClient(): SignInClient {
  let tries = 0;
  return {
    async signIn(email: string, password: string): Promise<SignInResult> {
      await wait(600);
      const people = PEOPLE as Record<string, { email: string }>;
      const who = Object.keys(people).find((k) => people[k]!.email === email);
      if (who && password.length >= 8) {
        if (gone(who)) return { kind: "ended" }; // C6: access ended -> its own drawn state
        // the artboards open for the person who signed in: Carson as himself, the others through the stored View as
        const viewers = VIEWERS as Record<string, string>;
        const v = Object.keys(viewers).find((k) => viewers[k] === who);
        if (v === "owner") storeSet("rooftec.viewAs", null);
        else viewAsSet(v);
        storeSet("rooftec.signedIn", v); // D20: the shell hides the Viewing as bar for the signed-in person
        return { kind: "ok", go: who === "jaran" ? CREW : DASHBOARD };
      }
      tries++;
      if (tries >= TRIES) {
        tries = 0;
        return { kind: "limited" };
      }
      return { kind: "wrong" };
    },
    // The invite link names nobody (the Owner also previews it from People), so Save writes no rooftec.signedIn.
    async setPassword(_token: string, _password: string): Promise<SetPasswordResult> {
      await wait(500);
      return { kind: "ok", go: DASHBOARD };
    },
  };
}

/** The design's hash for a view, written over the address as the design's own links do. */
const hashOf = (v: SignInView) => "state=" + v;

/** The browser effects of the page: the design's own (an anchor the canvas follows, the heading, the top). */
const env: SignInEnv = {
  go: () => (document.getElementById("pg-go") as HTMLAnchorElement | null)?.click(),
  view: (v) => {
    window.location.hash = hashOf(v);
  },
  focus: (id) => document.getElementById(id)?.focus(),
  entered: () => {
    setTimeout(() => {
      try {
        window.scrollTo(0, 0);
        document.getElementById("pg-h1")?.focus({ preventScroll: true });
      } catch {
        // no window: nothing to move
      }
    }, 0);
  },
};

/** The SignIn board's logic in the sample build: the production controller, the fixture client, the hash for the view. */
export class SampleSignIn extends DCLogic {
  private readonly c = new SignInController({
    client: sampleSignInClient(),
    env,
    href: DASHBOARD,
    view: viewOf(typeof window === "undefined" ? "" : window.location.hash),
    onChange: () => this.forceUpdate(),
  });
  private readonly onHash = () => this.c.show(viewOf(window.location.hash));

  // D100: nobody is signed in on this page, so it reads in English whatever the stored viewer's language.
  override renderVals() {
    return { ...this.c.bag(), shSideCls: storeGet("rooftec.side") === "closed" ? " is-col" : "" };
  }
  override componentDidMount(): void {
    window.addEventListener("hashchange", this.onHash);
  }
  override componentWillUnmount(): void {
    window.removeEventListener("hashchange", this.onHash);
    this.c.dispose();
  }
}
