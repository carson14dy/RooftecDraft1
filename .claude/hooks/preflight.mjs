#!/usr/bin/env node
// Chain of Command preflight. Runs once when a session starts.
// It checks and reports; it installs nothing. Whatever it prints is added to
// the session's context, so every line here costs tokens: keep it short.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const cloud = process.env.CLAUDE_CODE_REMOTE === 'true';
const where = cloud ? 'cloud' : 'local';
const fixTools = cloud
  ? 'the cloud environment setup script (docs/chain-of-command/cloud-setup.sh)'
  : 'see Stack in docs/chain-of-command/README.md';

const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const has = (cmd) => {
  try {
    execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch { return false; }
};

const ok = [];
const flags = [];

// 1. Tools on PATH.
const tools = ['rtk', 'graphify', 'rg'];
const missing = tools.filter((t) => !has(t));
if (missing.length === 0) ok.push('tools ok');
if (missing.length) flags.push(`not installed: ${missing.join(', ')}. Fix: ${fixTools}.`);

// 2. RTK is only useful once its Claude Code hook is in place.
if (!missing.includes('rtk')) {
  const settings = [
    join(homedir(), '.claude', 'settings.json'),
    join(root, '.claude', 'settings.json'),
    join(root, '.claude', 'settings.local.json'),
  ].map(read).join('\n');
  if (!/rtk/.test(settings)) flags.push('rtk is installed but its hook is not: run `rtk init -g`.');
}

// 3. Code graph: present, and not older than the last commit.
const report = join(root, 'graphify-out', 'GRAPH_REPORT.md');
if (!existsSync(report)) {
  flags.push('no code graph in this clone: run `/graphify .` before the first tier M or L mission.');
} else {
  let stale = false;
  try {
    const commit = Number(execSync('git log -1 --format=%ct', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim());
    stale = statSync(report).mtimeMs / 1000 < commit - 60;
  } catch { /* not a git repo, or no commits: nothing to compare */ }
  if (stale) flags.push('code graph is older than the last commit: run `graphify update .`.');
  else ok.push('graph fresh');
}

// 4. CLAUDE.md still has blanks.
const claudeMd = read(join(root, 'CLAUDE.md'));
const blanks = (claudeMd.match(/FILL IN/g) || []).length;
if (blanks) flags.push(`CLAUDE.md has ${blanks} FILL IN blanks: the checker needs the real commands.`);

// 5. Company brain reachable from this session.
const line = claudeMd.split('\n').find((l) => l.startsWith('- Company brain:')) || '';
const configured = (line.match(/ at `([^`]+)`/) || [])[1] || '';
const candidates = [configured, '../DYT-Brain', '../dyt-brain']
  .filter((p) => p && !p.includes('FILL IN'))
  .map((p) => resolve(root, p.replace(/^~(?=$|[\\/])/, homedir())));
const brain = candidates.find((p) => existsSync(join(p, '00 Inbox')));
const waitingDir = join(root, 'docs', 'brain-inbox');
let waiting = 0;
try { waiting = readdirSync(waitingDir).filter((f) => f.endsWith('.md')).length; } catch { /* none */ }
if (brain) ok.push('brain reachable');
else flags.push('brain not reachable: the scribe will save its note in docs/brain-inbox/ instead.');
if (waiting) flags.push(`${waiting} note(s) in docs/brain-inbox/ are waiting to be moved into the brain.`);

// Output: one line when all is well, one line per problem otherwise.
console.log(`preflight (${where}): ${ok.length ? ok.join(' · ') : 'nothing ready yet'}`);
for (const f of flags) console.log(`preflight: ${f}`);
