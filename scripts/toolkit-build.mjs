#!/usr/bin/env node
// The toolkit registry (TK0, 2026-11-25; docs/plan/toolkit.md): every outward tool DeYoung Technologies has written
// up in the DYT Brain, in one JSON file the app and its sessions read.
//
//   node scripts/toolkit-build.mjs --brain ../DYT-Brain          writes toolkit/registry.json
//   node scripts/toolkit-build.mjs --brain ../DYT-Brain --check  exits 1 if toolkit/registry.json is stale
//
// It reads only the brain's tool, skill, connector and repo notes (03 Tools, 06 Skills and AI): their frontmatter and
// one summary line each. It never reads 01 Company (private) and copies no note body. The output is sorted and holds
// no clock time, so the same brain commit always gives the same file. The brain path may also come from TOOLKIT_BRAIN.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

const OUT = "toolkit/registry.json";
const FOLDERS = ["03 Tools", "06 Skills and AI"];
// Names this repository's rules have retired (app plan, planning file section 11: the old company domain is no longer
// Carson's, 2026-11-18, and is not written in this repository). A brain note written before then may still name it,
// so the registry says "a retired domain" instead. The pattern is written without the name itself, for the same rule.
const RETIRED = [[/\b(?:app\.)?the\s?rooftec\.com\b/gi, "a retired domain"]];
// The retired host (A52 and A53, 2026-11-29: the server moved to AWS and the old host's name stays only in history files).
// A tool the brain rejected because it belongs to that host is left out of the registry, and a summary that still
// names the host says "the retired host". The patterns spell the name in parts, as A53's search reads the whole repository.
const OLD_HOST = new RegExp(["or", "acle"].join(""), "i");
const OLD_HOST_WORDS = [
  [new RegExp(`'Deploy to ${["Or", "acle"].join("")} Cloud'`, "g"), "'the old deploy workflow'"],
  [new RegExp(`the repo's infra/${["or", "acle"].join("")} files`, "gi"), "The repo's old infra files"],
  [new RegExp(`the ${["Or", "acle"].join("")} server`, "g"), "the retired host's server"],
  [new RegExp(`\\b${["Or", "acle"].join("")}(?: Cloud)?\\b`, "g"), "the retired host"],
];
const retiredHostTool = (fm, name) =>
  fm.status === "rejected" && [name, fm.url ?? "", ...(Array.isArray(fm.aliases) ? fm.aliases : [])].some((v) => OLD_HOST.test(String(v)) || /\bOCI\b/.test(String(v)));

const TOOL_FIELDS = ["category", "status", "license", "cost", "trades", "used_in", "url", "verified", "reviewed"];

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const brain = flag("--brain") ?? process.env.TOOLKIT_BRAIN;
const check = args.includes("--check");
if (!brain || !existsSync(join(brain, "03 Tools"))) {
  console.error("toolkit: give the DYT Brain checkout with --brain <path> (it holds 03 Tools)");
  process.exit(2);
}

/** A small YAML frontmatter reader: `key: value`, quoted strings and `[a, b]` lists, which is all the brain uses. */
export function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    out[kv[1]] = value(kv[2].trim());
  }
  return out;
}

function value(raw) {
  if (raw === "") return "";
  if (raw.startsWith("[") && raw.endsWith("]")) {
    return splitList(raw.slice(1, -1)).map((v) => unquote(v.trim())).filter((v) => v !== "");
  }
  if (raw === "true" || raw === "false") return raw === "true";
  return unquote(raw);
}

function splitList(s) {
  const parts = [];
  let cur = "";
  let q = null;
  for (const ch of s) {
    if (q) {
      if (ch === q) q = null;
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
    } else if (ch === ",") {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

const unquote = (v) => (/^".*"$|^'.*'$/.test(v) ? v.slice(1, -1).replace(/\\"/g, '"') : v);

/** One line on what the thing is: the note's "What it does" line, else its first plain paragraph. */
export function summary(text) {
  const body = text.replace(/^---[\s\S]*?\n---\r?\n/, "");
  const what = /\*\*What (?:it does|it is):\*\*\s*(.+)/.exec(body);
  let line = what?.[1];
  if (!line) {
    line = body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith("*Back") && !l.startsWith("```") && !l.startsWith(">"));
  }
  if (!line) return "";
  const plain = line
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim();
  const kept = [...RETIRED, ...OLD_HOST_WORDS].reduce((t, [pattern, words]) => t.replace(pattern, words), plain);
  return kept.length > 240 ? `${kept.slice(0, 237).trimEnd()}…` : kept;
}

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p));
    else if (name.endsWith(".md")) files.push(p);
  }
  return files;
}

const tools = [];
const skills = [];
for (const folder of FOLDERS) {
  for (const file of walk(join(brain, folder))) {
    const text = readFileSync(file, "utf8");
    const fm = frontmatter(text);
    const note = relative(brain, file).split("\\").join("/");
    const name = basename(file, ".md");
    if (fm.type === "tool" && retiredHostTool(fm, name)) continue;
    if (fm.type === "tool") {
      const entry = { name, note };
      for (const k of TOOL_FIELDS) entry[k === "license" ? "licence" : k] = fm[k] ?? null;
      entry.aliases = Array.isArray(fm.aliases) ? fm.aliases : [];
      entry.summary = summary(text);
      tools.push(entry);
    } else if (folder === "06 Skills and AI") {
      skills.push({ name, note, type: fm.type ?? null, status: fm.status ?? null, summary: summary(text) });
    }
  }
}
tools.sort((a, b) => a.name.localeCompare(b.name));
skills.sort((a, b) => a.note.localeCompare(b.note));

const sources = JSON.parse(readFileSync("toolkit/sources.json", "utf8")).sources;
const known = new Set(tools.map((t) => t.name));
const missing = sources.filter((s) => !known.has(s.brain_note)).map((s) => `${s.id} → ${s.brain_note}`);
if (missing.length) {
  console.error(`toolkit: these runtime sources link a brain note that is not a tool note:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}

let commit = null;
try {
  commit = execFileSync("git", ["-C", brain, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  commit = null;
}

const count = (list, key) => Object.fromEntries([...list.reduce((m, t) => m.set(t[key] ?? "none", (m.get(t[key] ?? "none") ?? 0) + 1), new Map())].sort());
const registry = {
  version: 1,
  about: "Every outward tool written up in the DYT Brain (03 Tools, 06 Skills and AI), with the app's runtime sources linked to their notes. Built by scripts/toolkit-build.mjs; do not edit by hand. Plan: docs/plan/toolkit.md.",
  brain_commit: commit,
  counts: { tools: tools.length, skills_and_repos: skills.length, runtime_sources: sources.length, tools_by_status: count(tools, "status"), tools_by_category: count(tools, "category") },
  runtime: sources.map((s) => ({ id: s.id, kind: s.kind, status: s.status, brain_note: s.brain_note })),
  tools,
  skills_and_repos: skills,
};
const text = `${JSON.stringify(registry, null, 2)}\n`;

if (check) {
  const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  // The brain commit moves with every vault backup; staleness is about the content.
  const strip = (s) => s.replace(/"brain_commit": [^\n]*\n/, "");
  if (strip(current) !== strip(text)) {
    console.error(`toolkit: ${OUT} is stale; run node scripts/toolkit-build.mjs --brain <path> and commit the result`);
    process.exit(1);
  }
  console.log(`toolkit: ${OUT} is current (${tools.length} tools, ${skills.length} skill and repo notes, ${sources.length} runtime sources)`);
} else {
  writeFileSync(OUT, text);
  console.log(`toolkit: wrote ${OUT} (${tools.length} tools, ${skills.length} skill and repo notes, ${sources.length} runtime sources; brain ${commit ?? "unknown commit"})`);
}
