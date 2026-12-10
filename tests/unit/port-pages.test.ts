// The page parts live in their own files (A49), so a live route that draws Page and PageAfter does not reach the shell blocks.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.join(__dirname, "../../app/ui/generated");
const PAGES = path.join(DIR, "_pages");
const read = (f: string) => readFileSync(f, "utf8");
const boards = readdirSync(PAGES).filter((f) => f.endsWith(".tsx"));

describe("page parts split from the board file (A49)", () => {
  it("has page files", () => expect(boards.length).toBeGreaterThan(0));

  for (const f of boards) {
    const name = f.replace(/\.tsx$/, "");
    it(`${name}: the board re-exports the _pages parts and defines none itself`, () => {
      const page = read(path.join(PAGES, f));
      const board = read(path.join(DIR, f));
      expect(existsSync(path.join(DIR, f))).toBe(true);
      const parts = [...page.matchAll(/^export function (Page\w*)\(/gm)].map((m) => m[1]);
      expect(parts).toContain("Page");
      expect(parts).toContain("PageAfter");
      const re = board.match(/^import \{ ([^}]+) \} from "\.\/_pages\/([^"]+)";$/m);
      expect(re?.[2]).toBe(name);
      expect(re?.[1]!.split(", ")).toEqual(parts);
      expect(board).toContain(`export { ${parts.join(", ")} };`);
      for (const p of parts) expect(board).not.toMatch(new RegExp(`function ${p}\\(`));
      expect(page).not.toMatch(/export default/);
      // The point of the split: the page parts never import the shell blocks the board's default export draws.
      expect(page).not.toMatch(/from "[^"]*_shell\/(Header|Nav|Foot|Rail)"/);
    });
  }

  it("Settings: the holds heading draws only when the setting has holds text", () => {
    const page = read(path.join(PAGES, "Settings.tsx"));
    const m = page.match(/\{v\.pgD\?\.holds \? <>\n<h3 className=\{"kit-h3"\}>\n\{"What it holds back"\}\n<\/h3>\n<p className=\{"kit-p"\}>\n\{I\(v\.pgD\?\.holds\)\}\n<\/p>\n<\/> : null\}/);
    expect(m).not.toBeNull();
    expect(page.match(/What it holds back/g)).toHaveLength(1);
  });

  // A50: the parts of the Settings board with fixed text and no source on the live page, each wrapped in its flag. The sample logic sets
  // no such flag, so the gate reads `!== false` and the 31 pictures still draw them.
  const gate = (flag: string, body: string) => new RegExp(`\\{v\\.${flag} !== false \\? <>\\n${body}</> : null\\}`);
  const settings = () => read(path.join(PAGES, "Settings.tsx"));
  const each = (text: string) => expect(settings().match(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))).toHaveLength(1);

  it("Settings: the role notice line draws only with hasRoleNotices", () => {
    const m = settings().match(gate("hasRoleNotices", `<p className=\\{"kit-p kit-muted"\\}>\\n\\{"The General contractor is offered job, delivery, upload and change-order notices\\. A change applies to everyone with that role\\."\\}\\n</p>\\n`));
    expect(m).not.toBeNull();
    each("A change applies to everyone with that role");
  });
  it("Settings: the licence expiry line draws only with hasLicenceExpiry (no notice kind raises that bell item)", () => {
    const m = settings().match(gate("hasLicenceExpiry", `<p className=\\{"kit-p kit-muted"\\}>\\n\\{"A license that is not entered never reads as valid\\. One that expires within 30 days raises a bell item\\."\\}\\n</p>\\n`));
    expect(m).not.toBeNull();
    each("A license that is not entered never reads as valid");
  });
  it("Settings: the device alerts heading and switch draw only with hasDeviceAlerts", () => {
    const m = settings().match(gate("hasDeviceAlerts", `<h3 className=\\{"kit-h3"\\}>\\n\\{"This device"\\}\\n</h3>\\n<div className=\\{"pg-blk pg-sw"\\}>[\\s\\S]*?\\{I\\(v\\.pgAlertText\\)\\}\\n</span>\\n</p>\\n</div>\\n`));
    expect(m).not.toBeNull();
    expect(m![0]).toContain("aria-label={\"Alerts on this device\"}");
    each('{"This device"}');
  });
  it("Settings: the storm alert block, with its In use now line, draws only with hasAlertSettings", () => {
    const m = settings().match(gate("hasAlertSettings", `<h3 className=\\{"kit-h3"\\}>\\n\\{"Storm alert for past customers"\\}\\n</h3>\\n[\\s\\S]*?No homeowner is messaged\\."\\}\\n</p>\\n`));
    expect(m).not.toBeNull();
    expect(m![0]).toContain('{"In use now: "}');
    each('{"In use now: "}');
  });
  it("Settings: the Applies to field (#pg-f-eff) draws only with hasEffectiveFrom", () => {
    const m = settings().match(gate("hasEffectiveFrom", `<label className=\\{"sv-lab"\\}>\\n\\{I\\(v\\.pgS\\?\\.effLabel\\)\\}\\n<input id=\\{"pg-f-eff"\\}[^\\n]*\\n</label>\\n\\{\\(v\\.pgErr\\?\\.eff\\) \\? <>\\n<p id=\\{"pg-e-eff"\\} className=\\{"sv-err"\\}>\\n\\{I\\(v\\.pgErr\\?\\.eff\\)\\}\\n</p>\\n</> : null\\}\\n`));
    expect(m).not.toBeNull();
    each('id={"pg-f-eff"}');
  });
  // A gate holds the whole part: from its first line to its last, under its flag, and the text it names is in the board exactly once.
  it("Settings: the licence Not required button draws only with hasLicenceNotRequired", () => {
    expect(settings().match(gate("hasLicenceNotRequired", `<button type=\\{"button"\\} className=\\{"kit-act sv-f"\\} disabled=\\{\\$l\\?\\.dis\\} onClick=\\{\\$l\\?\\.none\\}>\\n\\{"Not required"\\}\\n</button>\\n`))).not.toBeNull();
    each('{"Not required"}');
  });
  it("Settings: the Counsel and CPA question headings and lists draw only with hasQuestionLists", () => {
    for (const [title, count] of [["Counsel", "pgQcN"], ["CPA", "pgQaN"]] as const) {
      const m = settings().match(gate("hasQuestionLists", `<h3 className=\\{"kit-h3"\\}>\\n\\{"${title} questions "\\}\\n<span className=\\{"sv-num"\\}>\\n\\{I\\(v\\.${count}\\)\\}\\n</span>\\n</h3>\\n<ol className=\\{"pg-ol pg-q"\\}>\\n[\\s\\S]*?</Fragment>\\) : null\\}\\n</ol>\\n`));
      expect(m, title).not.toBeNull();
      each(`{"${title} questions "}`);
    }
  });
  it("Settings: the Default person for new leads fieldset and its paragraph draw only with hasDefaultLeadPerson", () => {
    const m = settings().match(gate("hasDefaultLeadPerson", `<fieldset className=\\{"kit-fs pg-blk"\\}>\\n<legend className=\\{"sv-lab"\\}>\\n\\{"Default person for new leads"\\}\\n</legend>\\n[\\s\\S]*?</div>\\n</fieldset>\\n`));
    expect(m).not.toBeNull();
    expect(m![0]).toContain("A lead with no maker in the field");
    each('{"Default person for new leads"}');
  });
  it("Settings: the retired-value line draws only with hasRetireNote", () => {
    expect(settings().match(gate("hasRetireNote", `<p className=\\{"kit-p kit-muted"\\}>\\n\\{"A retired value leaves the pick lists\\. Records that already use it keep it\\."\\}\\n</p>\\n`))).not.toBeNull();
    each("A retired value leaves the pick lists.");
  });
  it("Settings: the Hail, wind and pins heading draws only with hasStormRows", () => {
    expect(settings().match(gate("hasStormRows", `<h3 className=\\{"kit-h3"\\}>\\n\\{"Hail, wind and pins"\\}\\n</h3>\\n`))).not.toBeNull();
    each('{"Hail, wind and pins"}');
  });
  it("Settings: the peddler licence row and the retire reasons are data rows, with no fixed text in the board to wrap", () => {
    const t = settings();
    expect(t).not.toMatch(/peddler/i);
    expect(t).not.toMatch(/retire reason/i);
    expect(t).toContain("v.pgLic");
    expect(t).toContain("v.pgLists");
  });
});
