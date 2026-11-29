// Blocks commits that contain credentials (N18-20). GitHub Free private repositories
// have no secret scanning, so this pre-commit hook and the CI check stand in.
//
//   node scripts/secret-scan.mjs --staged   scan what is staged (the pre-commit hook)
//   node scripts/secret-scan.mjs --all      scan every tracked file (CI)
//
// A line that must hold a look-alike, such as a documented fake, carries the
// marker "secret-scan: allow". Findings name the file, line and rule, never the value.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const RULES = [
  ["AWS access key ID", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  // A 40-character AWS secret access key after a name that says so (A52). The key ID rule above catches the other half.
  ["AWS secret access key", /(?:aws[_-]?secret[_-]?(?:access[_-]?)?key|secret[_-]?access[_-]?key)["']?\s*[:=]\s*["']?[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/i],
  ["private key block", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Stripe live key", /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}/],
  [
    "credential assignment",
    /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i,
  ],
];
const ALLOW = "secret-scan: allow";
const MAX_BYTES = 2_000_000;

const mode = process.argv.includes("--staged") ? "staged" : process.argv.includes("--all") ? "all" : null;
if (!mode) {
  console.error("usage: node scripts/secret-scan.mjs --staged | --all");
  process.exit(2);
}

const git = (args, options = {}) => execFileSync("git", args, { maxBuffer: 64 * 1024 * 1024, ...options });

const files =
  mode === "staged"
    ? git(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]).toString("utf8").split("\0").filter(Boolean)
    : git(["ls-files", "-z"]).toString("utf8").split("\0").filter(Boolean);

const findings = [];
for (const file of files) {
  let content;
  try {
    content = mode === "staged" ? git(["show", `:${file}`]) : readFileSync(file);
  } catch {
    continue; // deleted or unreadable
  }
  if (content.length > MAX_BYTES || content.includes(0)) continue; // large or binary
  const lines = content.toString("utf8").split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.includes(ALLOW)) return;
    for (const [rule, pattern] of RULES) {
      if (pattern.test(line)) findings.push(`${file}:${i + 1}: ${rule}`);
    }
  });
}

if (findings.length > 0) {
  console.error(`secret scan: ${findings.length} possible credential(s) found; nothing was committed.`);
  for (const f of findings) console.error(`  ${f}`);
  console.error("Move secrets to a git-ignored .env file. For a documented fake, add the marker 'secret-scan: allow' to the line.");
  process.exit(1);
}
console.log(`secret scan: ${files.length} file(s) checked (${mode}), no credentials found.`);
