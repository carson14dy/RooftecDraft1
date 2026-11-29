// Main skips the jobs its own pull request already passed (ci-main-dedupe, Carson 2026-11-29: "just do recommended").
//
// A push to main used to re-run every job. When the pull request merged by this push passed CI on code that is
// byte for byte what main now holds, the jobs a pull request runs (Node 26 checks, end-to-end, database, visual,
// canvas, setup files) are skipped on main. Only the jobs a pull request never runs stay: Node 24 checks, the stack
// check, and the arm64 stack when its files changed.
//
// Why the chain stays sound: a pull request run skips a job whose files did not change, and "skipped" counts as
// success. That is safe because each pull request's base was a main commit that was itself tested in full or was
// itself deduped from a pull request that was. Nothing untested reaches main by this route: the code on main equals
// the code a passing run saw (the tree test below), or the whole run happens again.
//
// Anything short of a clear yes runs everything: no pull request, more than one, a run that is missing, not a
// pull request run, not this workflow or not "success", a head commit that cannot be read, trees that differ (another
// lane merged in between), or any API error. The decision is a pure function; the API calls are passed in, so tests
// stub them.
//
//   node scripts/ci-main-dedupe.mjs          (needs GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA; run in a checkout of the push)
//
// Prints `deduped=true|false` and the reason, and writes `deduped=...` to $GITHUB_OUTPUT when that is set. Plain Node
// and `gh api`, no packages: the CI job runs it before any install.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const WORKFLOW_PATH = ".github/workflows/ci.yml";

const no = (reason) => ({ deduped: false, reason });

/** The pull requests of `GET /repos/{repo}/commits/{sha}/pulls` that this push merged into main. */
export function mergedBy(pulls, sha, base = "main") {
  return (Array.isArray(pulls) ? pulls : []).filter((p) => p && p.merged_at && p.merge_commit_sha === sha && p.base && p.base.ref === base);
}

/** The newest run of this workflow for a pull request head commit, from `GET /repos/{repo}/actions/runs?head_sha=`. */
export function latestPullRequestRun(runsResponse, headSha) {
  const runs = (runsResponse && Array.isArray(runsResponse.workflow_runs) ? runsResponse.workflow_runs : []).filter(
    (r) => r && r.event === "pull_request" && r.head_sha === headSha && typeof r.path === "string" && r.path.split("@")[0] === WORKFLOW_PATH,
  );
  runs.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.run_attempt || 0) - (a.run_attempt || 0));
  return runs[0] || null;
}

/**
 * The decision, pure. `pulls`: the commit's pull requests; `runs`: the runs for that pull request's head commit;
 * `headTree`: that head commit's tree; `mainTree`: this push's tree.
 */
export function decide({ sha, pulls, runs, headTree, mainTree }) {
  const prs = mergedBy(pulls, sha);
  if (prs.length === 0) return no("no pull request was merged by this push");
  if (prs.length > 1) return no("more than one pull request matches this push");
  const pr = prs[0];
  const headSha = pr.head && pr.head.sha;
  if (!headSha) return no(`pull request ${pr.number} has no head commit`);
  const run = latestPullRequestRun(runs, headSha);
  if (!run) return no(`no CI run of pull request ${pr.number} for ${headSha.slice(0, 7)}`);
  if (run.status !== "completed" || run.conclusion !== "success") return no(`the CI run of pull request ${pr.number} for ${headSha.slice(0, 7)} is ${run.conclusion || run.status}, not success`);
  if (!headTree || !mainTree) return no("a tree could not be read");
  if (headTree !== mainTree) return no(`main's tree ${String(mainTree).slice(0, 7)} differs from pull request ${pr.number}'s head tree ${String(headTree).slice(0, 7)}`);
  return { deduped: true, reason: `pull request ${pr.number} passed CI (run ${run.id}) on head ${headSha.slice(0, 7)}, and main's tree equals its head tree` };
}

/**
 * Makes the calls and decides. `api(path)` returns parsed JSON or throws; `treeOfHead()` returns main's tree.
 * Any failure is "not deduped".
 */
export function check({ repo, sha, api, treeOfHead }) {
  try {
    const pulls = api(`repos/${repo}/commits/${sha}/pulls?per_page=100`);
    const prs = mergedBy(pulls, sha);
    // Only the calls the decision needs: a push with no single pull request stops at the first call.
    if (prs.length !== 1) return decide({ sha, pulls, runs: null, headTree: null, mainTree: null });
    const headSha = prs[0].head && prs[0].head.sha;
    if (!headSha) return decide({ sha, pulls, runs: null, headTree: null, mainTree: null });
    const runs = api(`repos/${repo}/actions/runs?head_sha=${headSha}&event=pull_request&per_page=100`);
    const headTree = api(`repos/${repo}/git/commits/${headSha}`).tree.sha;
    return decide({ sha, pulls, runs, headTree, mainTree: treeOfHead() });
  } catch (e) {
    return no(`API or git error: ${e && e.message ? String(e.message).split("\n")[0] : e}`);
  }
}

function main() {
  const repo = process.env.GITHUB_REPOSITORY || "";
  const sha = process.env.GITHUB_SHA || "";
  let result;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[0-9a-f]{40}$/.test(sha)) {
    result = no("repository or commit not known");
  } else {
    result = check({
      repo,
      sha,
      api: (path) => JSON.parse(execFileSync("gh", ["api", "-H", "Accept: application/vnd.github+json", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })),
      treeOfHead: () => execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim(),
    });
  }
  console.log(`${result.deduped ? "deduped" : "not deduped"}: ${result.reason}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `deduped=${result.deduped}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
