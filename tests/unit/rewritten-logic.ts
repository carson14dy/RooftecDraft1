// The logic a rewritten board mounts in the sample build (tools/port REWRITTEN), for the tests that load every board's logic:
// Sign in's own class (A24) and Settings' (A50b), which stands on the design's shared shell logic as ./screen.tsx hands it over.
import { SampleSignIn } from "../../app/sample/signin-client";
import { sampleSettings, type ShellModule } from "../../app/sample/settings-client";
import { sampleProduction } from "../../app/sample/production-design";
import { sampleAgreement } from "../../app/sample/agreement-design";
import { sampleDocument, type DocsModule } from "../../app/sample/document-design";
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
  throw new Error(`no rewritten logic for ${name}`);
}
