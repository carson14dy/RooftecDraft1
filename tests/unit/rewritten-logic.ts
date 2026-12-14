// The logic a rewritten board mounts in the sample build (tools/port REWRITTEN), for the tests that load every board's logic:
// Sign in's own class (A24) and Settings' (A50b), which stands on the design's shared shell logic as ./screen.tsx hands it over,
// and the boards whose design logic moved from app/ui/legacy/ to app/sample/<board>-design.ts (A36b and the logic moves).
import { SampleSignIn } from "../../app/sample/signin-client";
import { sampleSettings, type ShellModule } from "../../app/sample/settings-client";
import { sampleProduction } from "../../app/sample/production-design";
import { sampleAgreement } from "../../app/sample/agreement-design";
import { sampleDocument, type DocsModule } from "../../app/sample/document-design";
import { sampleTeamHub } from "../../app/sample/teamhub-design";
import { sampleTeamHubCustomers } from "../../app/sample/teamhub-customers-design";
import { sampleCustomerDrawer } from "../../app/sample/customer-drawer-design";
import { sampleOverview } from "../../app/sample/overview-design";
import { sampleLead } from "../../app/sample/lead-design";
import { sampleMeasure } from "../../app/sample/measure-design";
import { sampleMaterials } from "../../app/sample/materials-design";
import { sampleCloseout } from "../../app/sample/closeout-design";
import { sampleQuote } from "../../app/sample/quote-design";
import { samplePayments } from "../../app/sample/payments-design";
import { samplePricebook } from "../../app/sample/pricebook-design";
import { sampleCanvass } from "../../app/sample/canvass-design";
import { sampleCanvassPhone } from "../../app/sample/canvass-phone-design";
import { sampleDashboard } from "../../app/sample/dashboard-design";
import { samplePipeline } from "../../app/sample/pipeline-design";
import { sampleReports } from "../../app/sample/reports-design";
import { sampleTools } from "../../app/sample/tools-design";
import { sampleIndex } from "../../app/sample/index-design";
import { sampleCustomerLink } from "../../app/sample/customer-link-design";
import type { LogicClass } from "../../app/ui/dc";
// @ts-expect-error the port tool is plain JavaScript
import { REWRITTEN } from "../../tools/port/port.mjs";

/** Moved boards that stand on the shared shell logic alone (logic moves, 2026-12-14): board name -> the sample factory. */
const SHELL_DESIGN: Record<string, (shell: ShellModule) => LogicClass> = {
  TeamHub: sampleTeamHub,
  "TeamHub-Customers": sampleTeamHubCustomers,
  CustomerDrawer: sampleCustomerDrawer,
  "Survey2-Project": sampleOverview,
  "Project-Lead": sampleLead,
  "Project-Measure": sampleMeasure,
  "Project-Materials": sampleMaterials,
  "Project-Closeout": sampleCloseout,
  "Survey2-Quote": sampleQuote,
  "Project-Payments": samplePayments,
  "Pricebook": samplePricebook,
  Canvass: sampleCanvass,
  "Canvass-Phone": sampleCanvassPhone,
  "Artboard-brj7": sampleDashboard,
  Pipeline: samplePipeline,
  Reports: sampleReports,
  Tools: sampleTools,
  Index: sampleIndex,
};

/** Moved boards that stand on the shared shell logic and the design's document logic (logic moves, 2026-12-14). */
const DOCS_DESIGN: Record<string, (shell: ShellModule, docs: DocsModule) => LogicClass> = {
  "Customer-Link": sampleCustomerLink,
};

/** A board whose logic is the sample build's (tools/port REWRITTEN) and stands on the design's shared shell logic: every rewritten board but Sign in. */
export const onSampleShell = (name: string): boolean => Object.hasOwn(REWRITTEN, name) && name !== "SignIn";

export async function rewrittenLogic(name: string, logics: Record<string, () => Promise<unknown>>): Promise<LogicClass> {
  if (name === "SignIn") return SampleSignIn;
  if (name === "Settings") return sampleSettings((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (name === "Project-Production") return sampleProduction((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (name === "Project-Agreement") return sampleAgreement((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (name === "Document") {
    const shell = (await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule;
    return sampleDocument(shell, (await logics["../../app/ui/legacy/_docs.logic.ts"]!()) as DocsModule);
  }
  if (Object.hasOwn(SHELL_DESIGN, name)) return SHELL_DESIGN[name]!((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (Object.hasOwn(DOCS_DESIGN, name)) {
    const shell = (await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule;
    return DOCS_DESIGN[name]!(shell, (await logics["../../app/ui/legacy/_docs.logic.ts"]!()) as DocsModule);
  }
  throw new Error(`no rewritten logic for ${name}`);
}

/** A board's logic for a test: the sample build's for a rewritten board, else the design's from app/ui/legacy/. */
export async function boardLogic(name: string, logics: Record<string, () => Promise<unknown>>): Promise<LogicClass> {
  if (Object.hasOwn(REWRITTEN, name)) return rewrittenLogic(name, logics);
  return ((await logics[`../../app/ui/legacy/${name}.logic.ts`]!()) as { default: LogicClass }).default;
}
