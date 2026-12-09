# Chain of Command: Claude Code crew kit

Built 2026-12-08 against the Claude Code docs at code.claude.com. Not yet run end to end: start with one small tier M task and read `/usage` afterwards.

## Who
| Role | Model | Where it lives |
|---|---|---|
| CEO, on call | Fable 5.2 as `/advisor` | `advisorModel` in `.claude/settings.json` |
| Coordinator and project manager | Opus 5.5, effort high | main session, rules in `CLAUDE.md` |
| builder, fixer, reviewer | Sonnet 5.5 | `.claude/agents/` |
| Explore (scout), checker, scribe | Haiku 5.5 | `.claude/agents/` |

Memory is DYT Brain, the Obsidian vault. Explore recalls from it by the vault's own steps, and scribe files into it by the Note standard.

## What
A drop-in `.claude` setup that routes each kind of work to the cheapest model that does it well, runs every change through build, check, review and fix passes, and brings the advisor in at three gates only.

- `CLAUDE.md`: project commands plus the coordinator's routing, tiers, gates and budgets.
- `.claude/settings.json`: Opus main model, Fable advisor, effort high, fork mode off, and the preflight hook.
- `.claude/hooks/preflight.mjs`: a session-start check. It reports what is missing in one line each and installs nothing.
- `.claude/agents/*.md`: six workers.
- `.claude/skills/mission/SKILL.md`: the ten-pass loop, run as `/mission`.
- `docs/briefs/TEMPLATE.md`: the handoff format Claude chat fills in.
- `docs/chain-of-command/cloud-setup.sh`: the setup script for a cloud environment.

## When
- Tier S (one file, about 30 lines): the coordinator edits, checker confirms.
- Tier M (a feature or bug): full loop, no advisor.
- Tier L (schema, auth, payments, public API, infra, four or more tickets): full loop plus the plan, strike and done gates.
- Bigger than about eight parallel workers: ask for a dynamic workflow instead (`ultracode:` in the prompt), and name Haiku for the audit stages.

## Where: the stack
Ranked by what each piece buys for accuracy, tokens and time. Install in this order.

| # | Piece | Buys | This PC, once | Each repo, once | Cloud |
|---|---|---|---|---|---|
| 1 | This kit | routing, passes, gates, preflight | nothing | copy in and commit | arrives with the clone |
| 2 | Check commands and Stop hook | "done" is enforced, not claimed | nothing | Commands block in `CLAUDE.md`; hook below | runs in one-repo sessions |
| 3 | graphify | a map before any search | `uv tool install graphifyy` | `graphify install --project`, `/graphify .`, `graphify hook install` | setup script |
| 4 | RTK, rtk-oss edition | shorter shell output | installer with `RTK_EDITION=oss`, then `rtk init -g`. Needs Carson's yes on this PC | nothing | setup script |
| 5 | mattpocock skills | a spec and tickets before code | `claude plugin install mattpocock-skills@claude-plugins-official` | `/setup-matt-pocock-skills` | add it at claude.ai/customize/plugins |
| 6 | DYT Brain | facts, decisions and how-tos | vault folder, added with `/add-dir` | Company brain line in `CLAUDE.md` | attach the DYT-Brain repo, or let notes wait in `docs/brain-inbox/` |

Leave out of app repos: a second process driver (Superpowers, get-shit-done, gstack) and skill packs that never touch code. Every enabled skill adds its description to every session.

## Why
- Reading and test output stay in Haiku contexts, so the Opus transcript stays small.
- Each advisor call re-reads the whole main transcript, uncached. A small transcript makes each call cheaper, and three gates cap the count.
- A reviewer that never saw the build catches what the builder talked itself into.
- A project agent named `Explore` replaces the built-in one, which otherwise runs on the main session's model.
- Checks that run by hook happen every time. Checks that are only asked for happen most of the time.

## How

### Install once: this PC
1. Claude Code v2.1.321 or later (`claude --version`). Fable 5.2 as advisor needs it.
2. graphify: `uv tool install graphifyy`.
3. RTK, in Git Bash, after Carson's yes: `curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/refs/heads/master/install.sh | RTK_EDITION=oss sh`, then `rtk init -g --dry-run`, then `rtk init -g`. Keep telemetry off, per `03 Tools/RTK.md` in DYT Brain.
4. mattpocock skills: `claude plugin install mattpocock-skills@claude-plugins-official`.
5. If `/advisor fable` will not save: run `/model fable`, accept the usage-credits prompt, then `/model opus` to switch back. On some plans Fable bills to usage credits.

### Install once: each repo
1. Copy the contents of this folder into the repo root (`.claude` is a hidden folder, so copy it too). If the repo already has `CLAUDE.md` or `.claude/settings.json`, merge the contents instead of replacing the file.
2. Fill in every `FILL IN` in `CLAUDE.md`: the commands, and the Company brain path.
3. `graphify install --project`, then `/graphify .` in Claude Code, then `graphify hook install`.
4. `/setup-matt-pocock-skills`.
5. Commit, so cloud sessions get all of it with the clone.

### Install once: the cloud environment
1. At claude.ai/code, open the environment and paste `cloud-setup.sh` into its Setup script. It installs graphify and rtk-oss before Claude Code starts, and the result is cached for later sessions.
2. Add the mattpocock plugin at claude.ai/customize/plugins. Cloud sessions use the plugins and skills enabled on your claude.ai account, not the ones on this PC.
3. While there, turn off the packs that coding never uses.

### Every new session
1. One repo, one task. Local: `claude` in the repo. Cloud: a new session on the repo, in the environment that has the setup script.
2. Read the preflight line. Fix what it flags before the first mission.
3. Confirm `/model` (Opus 5.5), `/effort` (high) and `/advisor`. A cloud session does not read this PC's settings.
4. Run `/mission docs/briefs/<name>.md`, or `/mission` followed by the task.
5. Before an unrelated task, `/clear`.
6. At the end, read the evidence lines in the report. The record pass has filed the session note.

Once a week: `/usage` for the share each agent took, `/context` for what fills the window, and `claude plugin details <name>` for a plugin's always-on cost.

### Optional: enforce the check
Add to the `hooks` block in `.claude/settings.json`, with your own command. Exit code 2 sends the coordinator back to work.

    "Stop": [
      { "hooks": [ { "type": "command", "command": "YOUR TYPECHECK OR TEST COMMAND 1>&2 || exit 2" } ] }
    ]

### Budget mode
Same agents, cheaper lead: `claude --model sonnet --advisor opus`.

## Limits
- The advisor tool is experimental and Claude decides when to call it. The gates are instructions, not a switch.
- Subagents inherit the advisor. Workers are told to leave it to the coordinator; nothing enforces that.
- "Read-only" for Explore and reviewer covers Edit and Write (they do not have those tools). Their Bash use is limited by instruction only.
- A cloud session with more than one repo attached runs no hooks from any repo's settings: no preflight, no Stop hook, no graphify guard. Keep app sessions to one repo and let the scribe park notes in `docs/brain-inbox/`, or attach the brain and accept the loss.
- The scribe writes into DYT Brain only when the vault folder is reachable from the session. It saves files and stops; it never commits or pushes.
- `maxTurns` caps on Explore, checker, scribe and fixer return a partial result when hit. Raise them if a large repo needs more.
- Fork mode is off so the coordinator can wait for a worker's report. While it waits, the session is busy; Ctrl+B moves a running worker to the background.
- `rtk init -g` inside the cloud setup script is unchecked: if preflight says the hook is missing, run it once in the session.
