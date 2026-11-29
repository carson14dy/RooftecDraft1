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
// The chain is checked, not assumed: main's previous commit (BEFORE) must have a successful push run of ci.yml on main,
// and the pull request's head must already contain it (compare behind_by 0), so the pull request's merge ref was exactly
// its head tree. A run that was re-run and turned green counts as success: the newest run is the one that counts.
//
// Anything short of a clear yes runs everything: no pull request, more than one, a run that is missing, not a
// pull request run, not tied to this pull request (listed on main, or run from its branch in this repository), not "success", a head commit that cannot be read, trees that differ (another
// lane merged in between), or any API error. The decision is a pure function; the API calls are passed in, so tests
// stub them.
//
//   node scripts/ci-main-dedupe.mjs          (needs GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, BEFORE = the push's `before`; run in a checkout of the push)
//
// Prints `deduped=true|false` and the reason, and writes `deduped=...` to $GITHUB_OUTPUT when that is set. Plain Node
// and `gh api`, no packages: the CI job runs it before any install.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HEX40 = /^[0-9a-f]{40}$/;
const ZERO = "0".repeat(40);
const no = (reason) => ({ deduped: false, reason });
const isSha = (x) => typeof x === "string" && HEX40.test(x) && x !== ZERO;

/** The pull requests of `GET /repos/{repo}/commits/{sha}/pulls` that this push merged into main. */
export function mergedBy(pulls, sha, base = "main") {
  return (Array.isArray(pulls) ? pulls : []).filter((p) => p && p.merged_at && p.merge_commit_sha === sha && p.base && p.base.ref === base);
}

const newestFirst = (a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.run_attempt || 0) - (a.run_attempt || 0);
const runsOf = (r) => (r && Array.isArray(r.workflow_runs) ? r.workflow_runs : []);

/**
 * The newest run of ci.yml for a pull request head commit, from `GET /repos/{repo}/actions/workflows/ci.yml/runs?head_sha=`.
 * It must be a pull_request run for this head commit, tied to pull request `number` in one of two ways:
 *   - its `pull_requests` lists that number with base `base`; or
 *   - it ran from this repository (`repo`) on the pull request's own branch (`headRef`), and the pull request's head is
 *     in this repository too. Once a pull request merges, GitHub returns its runs with an empty `pull_requests`, so
 *     main's push (always after the merge) needs this second way. A fork's run never matches it: its head repository
 *     is not this one.
 */
export function latestPullRequestRun(runsResponse, headSha, number, base = "main", { repo, headRef, headRepo } = {}) {
  const listed = (r) => Array.isArray(r.pull_requests) && r.pull_requests.some((p) => p && p.number === number && p.base && p.base.ref === base);
  const sameRepoBranch = (r) =>
    typeof repo === "string" && repo !== "" && headRepo === repo && typeof headRef === "string" && headRef !== "" &&
    r.head_branch === headRef && r.head_repository && r.head_repository.full_name === repo;
  const runs = runsOf(runsResponse).filter((r) => r && r.event === "pull_request" && r.head_sha === headSha && (listed(r) || sameRepoBranch(r)));
  runs.sort(newestFirst);
  return runs[0] || null;
}

/** The newest push run of ci.yml on main for main's previous commit, from the same endpoint. */
export function latestMainRun(runsResponse, before) {
  const runs = runsOf(runsResponse).filter((r) => r && r.event === "push" && r.head_sha === before && r.head_branch === "main");
  runs.sort(newestFirst);
  return runs[0] || null;
}

/**
 * The decision, pure. `before`: main's previous commit; `beforeRuns`: ci.yml runs for it; `pulls`: the push commit's
 * pull requests (merged into main by this push); `repo`: owner/name; `runs`: ci.yml runs for the pull request's head commit; `compare`: `compare/{before}...{head}`;
 * `headTree`: that head commit's tree; `mainTree`: this push's tree.
 */
export function decide({ repo, sha, before, beforeRuns, pulls, runs, compare, headTree, mainTree }) {
  if (!isSha(sha)) return no("this push's commit is not a 40-hex SHA");
  if (!isSha(before)) return no("main's previous commit is unknown (a new branch or an invalid SHA)");
  const prs = mergedBy(pulls, sha);
  if (prs.length === 0) return no("no pull request was merged by this push");
  if (prs.length > 1) return no("more than one pull request matches this push");
  const pr = prs[0];
  const headSha = pr.head && pr.head.sha;
  if (!isSha(headSha)) return no(`pull request ${pr.number} has no valid head commit`);
  // The chain: main's previous commit must itself have a green push run, or the PR's "skipped" jobs prove nothing.
  const prev = latestMainRun(beforeRuns, before);
  if (!prev) return no(`no CI push run on main for the previous commit ${before.slice(0, 7)}`);
  if (prev.status !== "completed" || prev.conclusion !== "success") return no(`the CI run on main for the previous commit ${before.slice(0, 7)} is ${prev.conclusion || prev.status}, not success`);
  const run = latestPullRequestRun(runs, headSha, pr.number, "main", { repo, headRef: pr.head.ref, headRepo: pr.head.repo && pr.head.repo.full_name });
  if (!run) return no(`no CI run of pull request ${pr.number} for ${headSha.slice(0, 7)} tied to the pull request (listed on main, or from its own branch in this repository)`);
  if (run.status !== "completed" || run.conclusion !== "success") return no(`the CI run of pull request ${pr.number} for ${headSha.slice(0, 7)} is ${run.conclusion || run.status}, not success`);
  // behind_by 0: the head already held main's previous commit, so the run's merge ref was exactly the head tree.
  if (!compare || compare.behind_by !== 0) return no(`pull request ${pr.number}'s head is not up to date with main's previous commit ${before.slice(0, 7)}`);
  if (!headTree || !mainTree) return no("a tree could not be read");
  if (headTree !== mainTree) return no(`main's tree ${String(mainTree).slice(0, 7)} differs from pull request ${pr.number}'s head tree ${String(headTree).slice(0, 7)}`);
  return { deduped: true, reason: `pull request ${pr.number} passed CI (run ${run.id}) on head ${headSha.slice(0, 7)}, which held main's green previous commit ${before.slice(0, 7)}, and main's tree equals its head tree` };
}

/**
 * Makes the calls and decides. `api(path)` returns parsed JSON or throws; `treeOfHead()` returns main's tree. Calls stop
 * as soon as the answer is no. Any failure is "not deduped".
 */
export function check({ repo, sha, before, api, treeOfHead }) {
  try {
    if (!isSha(sha) || !isSha(before)) return decide({ sha, before });
    const base = { repo, sha, before };
    const pulls = api(`repos/${repo}/commits/${sha}/pulls?per_page=100`);
    const prs = mergedBy(pulls, sha);
    const headSha = prs.length === 1 && prs[0].head ? prs[0].head.sha : null;
    if (!isSha(headSha)) return decide({ ...base, pulls });
    const wf = `repos/${repo}/actions/workflows/ci.yml/runs`;
    const beforeRuns = api(`${wf}?head_sha=${before}&event=push&branch=main&per_page=100`);
    const runs = api(`${wf}?head_sha=${headSha}&event=pull_request&per_page=100`);
    const compare = api(`repos/${repo}/compare/${before}...${headSha}`);
    const headTree = api(`repos/${repo}/git/commits/${headSha}`).tree.sha;
    return decide({ ...base, pulls, beforeRuns, runs, compare, headTree, mainTree: treeOfHead() });
  } catch (e) {
    return no(`API or git error: ${e && e.message ? String(e.message).split("\n")[0] : e}`);
  }
}

function main() {
  const repo = process.env.GITHUB_REPOSITORY || "";
  const sha = process.env.GITHUB_SHA || "";
  const before = process.env.BEFORE || "";
  let result;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !isSha(sha) || !isSha(before)) {
    result = no("repository or commit not known");
  } else {
    result = check({
      repo,
      sha,
      before,
      api: (path) => JSON.parse(execFileSync("gh", ["api", "-H", "Accept: application/vnd.github+json", path], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })),
      treeOfHead: () => execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim(),
    });
  }
  console.log(`${result.deduped ? "deduped" : "not deduped"}: ${result.reason}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `deduped=${result.deduped}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
