// The logic a rewritten board mounts in the sample build (tools/port REWRITTEN), for the tests that load every board's logic:
// Sign in's own class (A24) and Settings' (A50b), which stands on the design's shared shell logic as ./screen.tsx hands it over.
import { SampleSignIn } from "../../app/sample/signin-client";
import { sampleSettings, type ShellModule } from "../../app/sample/settings-client";
import { sampleProduction } from "../../app/sample/production-design";
import { sampleAgreement } from "../../app/sample/agreement-design";
import { sampleDocument, type DocsModule } from "../../app/sample/document-design";
import { sampleOverview } from "../../app/sample/overview-design";
import { sampleLead } from "../../app/sample/lead-design";
import { sampleMeasure } from "../../app/sample/measure-design";
import { sampleMaterials } from "../../app/sample/materials-design";
import { sampleCloseout } from "../../app/sample/closeout-design";
import { sampleQuote } from "../../app/sample/quote-design";
import { samplePayments } from "../../app/sample/payments-design";
import { samplePricebook } from "../../app/sample/pricebook-design";
// @ts-expect-error the port tool is plain JavaScript
import { REWRITTEN } from "../../tools/port/port.mjs";
import type { LogicClass } from "../../app/ui/dc";

export async function rewrittenLogic(name: string, logics: Record<string, () => Promise<unknown>>): Promise<LogicClass> {
  if (name === "SignIn") return SampleSignIn;
  if (name === "Settings") return sampleSettings((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (name === "Project-Production") return sampleProduction((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (name === "Project-Agreement") return sampleAgreement((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  if (name === "Document") {
    const shell = (await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule;
    return sampleDocument(shell, (await logics["../../app/ui/legacy/_docs.logic.ts"]!()) as DocsModule);
  }
  // Logic move (2026-12-14): the design's own logic for the job-tab boards, relocated to app/sample/<tab>-design.ts; each stands on the shared shell logic.
  const onShell: Record<string, (shell: ShellModule) => LogicClass> = { "Survey2-Project": sampleOverview, "Project-Lead": sampleLead, "Project-Measure": sampleMeasure, "Project-Materials": sampleMaterials, "Project-Closeout": sampleCloseout, "Survey2-Quote": sampleQuote, "Project-Payments": samplePayments, "Pricebook": samplePricebook };
  if (onShell[name]) return onShell[name]((await logics["../../app/ui/legacy/_shell.logic.ts"]!()) as ShellModule);
  throw new Error(`no rewritten logic for ${name}`);
}

/** Whether the sample build mounts a rewritten module for the board (tools/port REWRITTEN) instead of its design logic in app/ui/legacy/. */
export const isRewritten = (name: string): boolean => Object.hasOwn(REWRITTEN, name);

/** A board's logic as the sample build mounts it: its rewritten module (tools/port REWRITTEN) or its design logic in app/ui/legacy/. */
export async function boardLogic(name: string, logics: Record<string, () => Promise<unknown>>): Promise<LogicClass> {
  if (Object.hasOwn(REWRITTEN, name)) return rewrittenLogic(name, logics);
  return ((await logics[`../../app/ui/legacy/${name}.logic.ts`]!()) as { default: LogicClass }).default;
}
