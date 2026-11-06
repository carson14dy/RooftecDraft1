// Points git at .githooks so the pre-commit secret scan runs on every commit (N18-20).
// Runs from `npm install` (the "prepare" script). Outside a git checkout, such as
// inside a Docker build, it does nothing.
import { execFileSync } from "node:child_process";

try {
  execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { stdio: "ignore" });
  execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
  console.log("git hooks: core.hooksPath set to .githooks (pre-commit secret scan active)");
} catch {
  console.log("git hooks: not a git checkout, skipped");
}
