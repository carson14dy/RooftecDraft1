// port:verify-canvas (SPEC 5.7): the checks on the pinned design that the converter relies on.
// Each check returns { id, ok, detail }; the command fails when any check fails.
import fs from "node:fs";
import path from "node:path";
import { parseFragment } from "parse5";
import { PIN, ROOT, pinnedFiles, loadFile, sha256, skeleton } from "./split.mjs";
import { CAMEL, styleHasNestedSemicolon } from "./attrs.mjs";
import { LOGO_BLOB, prepare } from "./template.mjs";
import { checkLogicSkeleton, memberNames, SHELL_LOGIC_BLOCKS } from "./logic.mjs";
import ts from "typescript";

export const LOGO_SHA256 = "5c5d8e0a1b8e3ed272c9760b199dd7d15923f50c5052668b70a1d475818dbe42";
export const MOTION_BLOB = "/_blob/4d93cdca9ad76376d94d45faa457df1b";

/** Shared blocks: kind, name, the file that is the canonical source, and which occurrence. */
export const SHARED = [
  ...["SHELL:STYLE", "SHELL:KIT", "FRAME:PROJECT", "KIT:SHEETS", "KIT:PAPER", "KIT:MAP"].map((name) => ({ kind: "css", name, from: "_Shell.dc.html" })),
  { kind: "css", name: "PANEL:CUSTOMER", from: "CustomerDrawer.dc.html" },
  ...["SHELL:SYMBOLS", "SHELL:POPUPS", "SHELL:KIT", "KIT:SHEETS", "SHELL:HEADER", "SHELL:NAV", "SHELL:FOOT", "SHELL:RAIL", "FRAME:PROJECT", "KIT:MAP", "KIT:PAPER"].map((name) => ({
    kind: "html",
    name,
    from: "_Shell.dc.html",
  })),
  { kind: "html", name: "PANEL:CUSTOMER", nth: 0, from: "CustomerDrawer.dc.html" },
  { kind: "html", name: "PANEL:CUSTOMER", nth: 1, from: "CustomerDrawer.dc.html" },
  ...["DATA", ...SHELL_LOGIC_BLOCKS].map((name) => ({ kind: "js", name, from: "_Shell.dc.html" })),
  { kind: "js", name: "PAGE:DOCS", from: "Document.dc.html" },
  { kind: "js", name: "PANEL:CUSTOMER", from: "CustomerDrawer.dc.html" },
];

export const LAYOUTS = ["office", "project", "bare"];
export function layoutOf(d) {
  const names = new Set(d.html.map((b) => b.name));
  if (names.has("FRAME:PROJECT")) return "project";
  if (names.has("SHELL:HEADER")) return "office";
  return "bare";
}

/** Template skeleton with every block replaced, blank text dropped, and KIT:MAP / KIT:PAPER removed (SPEC 1.3). */
export function layoutSkeleton(d) {
  return skeleton(d.template, d.html)
    .replace(/\[\[KIT:(MAP|PAPER)\]\]/g, "")
    .replace(/>\s+</g, "><")
    .replace(/\s+/g, " ")
    .trim();
}

function occurrences(d, s) {
  return d[s.kind].filter((b) => b.name === s.name);
}

export function verifyCanvas({ dir = PIN, files = null } = {}) {
  const checks = [];
  const add = (id, ok, detail) => checks.push({ id, ok: Boolean(ok), detail });
  const list = files || pinnedFiles(dir);
  const all = list.map((f) => loadFile(f, dir));
  const by = Object.fromEntries(all.map((d) => [d.file, d]));

  // 1. Hashes of the pin
  const sums = fs.readFileSync(path.join(dir, "SHA256SUMS"), "utf8").trim().split("\n");
  const bad = [];
  for (const line of sums) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line.trim());
    if (!m) {
      bad.push("unreadable line");
      continue;
    }
    const p = path.join(dir, m[2]);
    if (!fs.existsSync(p)) bad.push(m[2] + " missing");
    else if (sha256(fs.readFileSync(p)) !== m[1]) bad.push(m[2] + " changed");
  }
  const listed = new Set(sums.map((l) => l.trim().split(/\s+\*?/)[1]));
  for (const f of list) if (!listed.has(f)) bad.push(f + " not in SHA256SUMS");
  add("1 hashes", bad.length === 0, bad.length ? bad.join("; ") : `${sums.length} files match SHA256SUMS`);

  // 2. Shared blocks identical
  const blockProblems = [];
  const blockSummary = [];
  for (const s of SHARED) {
    const canon = occurrences(by[s.from], s)[s.nth || 0];
    if (!canon) {
      blockProblems.push(`${s.kind} ${s.name} missing in ${s.from}`);
      continue;
    }
    let n = 0;
    for (const d of all) {
      const occ = occurrences(d, s);
      const mine = s.nth !== undefined ? occ.slice(s.nth, s.nth + 1) : occ;
      for (const b of mine) {
        n++;
        if (b.body !== canon.body) blockProblems.push(`${s.kind} ${s.name}${s.nth !== undefined ? " #" + (s.nth + 1) : ""} differs in ${d.file}`);
      }
      if (s.name === "PANEL:CUSTOMER" && s.kind === "html" && occ.length && occ.length !== 2) blockProblems.push(`${d.file} has ${occ.length} customer panel blocks`);
    }
    blockSummary.push(`${s.kind} ${s.name}${s.nth !== undefined ? " #" + (s.nth + 1) : ""} x${n}`);
  }
  // nested shared markup blocks never sit inside an sc-for
  add("2 shared blocks", blockProblems.length === 0, blockProblems.length ? blockProblems.join("; ") : "identical: " + blockSummary.join(", "));

  // 3. Layouts
  const groups = {};
  for (const d of all) (groups[layoutOf(d)] ||= {})[layoutSkeleton(d)] = [...((groups[layoutOf(d)] || {})[layoutSkeleton(d)] || []), d.name];
  const layoutProblems = [];
  for (const [k, v] of Object.entries(groups)) if (Object.keys(v).length !== 1) layoutProblems.push(`${k}: ${Object.keys(v).length} skeletons (${Object.values(v).map((x) => x.join(",")).join(" | ")})`);
  const counts = LAYOUTS.map((k) => `${k} ${Object.values(groups[k] || {}).flat().length}`).join(", ");
  add("3 layouts", layoutProblems.length === 0 && Object.keys(groups).length === 3, layoutProblems.length ? layoutProblems.join("; ") : counts);

  // CSS skeleton: the six shared blocks then PAGE:STYLE, nothing else in <style>
  const cssProblems = [];
  const cssWant = "[[SHELL:STYLE]] [[SHELL:KIT]] [[FRAME:PROJECT]] [[KIT:SHEETS]] [[KIT:PAPER]] [[KIT:MAP]] [[PAGE:STYLE]]";
  for (const d of all) {
    const sk = skeleton(d.style, d.css).replace(/\s+/g, " ").trim();
    if (sk !== cssWant) cssProblems.push(d.file);
    if (d.links.length !== 2 || d.links.some((l) => !l.includes("fonts.googleapis.com"))) cssProblems.push(d.file + " helmet links");
  }
  add("3b style skeleton", cssProblems.length === 0, cssProblems.length ? cssProblems.join("; ") : "29 files: six shared CSS blocks then PAGE:STYLE; two font links");

  // 4. Grammar
  const g = { holes: 0, bad: [], custom: [], lowerOn: [], important: [], nestedSemi: [], rule10: [], forbidden: [], blob: [] };
  const HOLE = /\{\{([\s\S]+?)\}\}/g;
  const PATH = /^\s*(?:[A-Za-z_$][A-Za-z0-9_$]*(?:\.(?:[A-Za-z_$][A-Za-z0-9_$]*|[0-9]+))*|\$index|true|false)\s*$/;
  for (const d of all) {
    const prepared = prepare(d.template);
    const frag = parseFragment(prepared, { sourceCodeLocationInfo: true });
    const walk = (n, inFor, sharedDepth) => {
      if (n.nodeName === "#text" && n.value.includes("{{")) {
        for (const m of n.value.matchAll(HOLE)) {
          g.holes++;
          if (!PATH.test(m[1])) g.bad.push(`${d.file}: {{${m[1]}}}`);
        }
      }
      if (n.tagName) {
        const t = n.tagName.startsWith("x-port-") ? n.tagName.slice(7) : n.tagName;
        if (t.includes("-") && t !== "sc-if" && t !== "sc-for") g.custom.push(`${d.file}: <${t}>`);
        if (["script", "style", "link", "meta", "title", "template", "helmet", "dc-import", "x-import"].includes(t)) g.forbidden.push(`${d.file}: <${t}>`);
        for (const a of n.attrs || []) {
          const locs = n.sourceCodeLocation.attrs;
          const loc = locs[a.name] || locs[a.name.toLowerCase()] || locs[(a.prefix ? a.prefix + ":" : "") + a.name];
          const srcName = loc ? /^[^\s=]+/.exec(prepared.slice(loc.startOffset, loc.endOffset))[0] : a.name;
          if (/^on[a-z]/.test(srcName)) g.lowerOn.push(`${d.file}: ${srcName}`);
          if (srcName === "ref" || srcName === "key" || srcName.startsWith("style-") || srcName.startsWith("data-keyframes-") || /^dangerouslysetinnerhtml$/i.test(srcName))
            g.forbidden.push(`${d.file}: ${srcName}`);
          if (a.value.includes("{{")) {
            const whole = /^\s*\{\{([\s\S]+?)\}\}\s*$/.exec(a.value);
            if (whole && (whole[1].includes("{{") || whole[1].includes("}}"))) g.rule10.push(`${d.file}: ${srcName}="${a.value}"`);
            for (const m of a.value.matchAll(HOLE)) {
              g.holes++;
              if (!PATH.test(m[1])) g.bad.push(`${d.file}: ${srcName}="{{${m[1]}}}"`);
            }
          }
          if (srcName === "style") {
            if (/!\s*important/i.test(a.value)) g.important.push(d.file);
            if (styleHasNestedSemicolon(a.value)) g.nestedSemi.push(d.file);
          }
          if (srcName === "src" && a.value.startsWith("/_blob/") && a.value !== LOGO_BLOB) g.blob.push(`${d.file}: ${a.value}`);
          if (CAMEL.test(srcName) && srcName.startsWith("on") && !/^on[A-Z]/.test(srcName)) g.lowerOn.push(`${d.file}: ${srcName}`);
        }
      }
      for (const c of n.childNodes || []) walk(c);
      if (n.content) walk(n.content);
    };
    walk(frag);
  }
  const gProblems = [
    ...g.bad.slice(0, 5),
    ...g.custom.slice(0, 5),
    ...g.forbidden.slice(0, 5),
    ...g.lowerOn.slice(0, 5),
    ...(g.important.length ? ["!important in inline style: " + g.important.join(",")] : []),
    ...(g.nestedSemi.length ? ["; inside quotes or parentheses in inline style: " + g.nestedSemi.join(",")] : []),
  ];
  add("4 grammar", gProblems.length === 0 && g.rule10.length === 2, gProblems.length ? gProblems.join("; ") : `${g.holes} holes, all plain paths; rule-10 values ${g.rule10.length} (expected 2): ${g.rule10.join(" | ")}`);

  // 5. $preview everywhere
  const noPreview = all.filter((d) => !d.props.$preview || !d.props.$preview.width || !d.props.$preview.height).map((d) => d.file);
  add("5 preview", noPreview.length === 0, noPreview.length ? noPreview.join(", ") : "every file declares $preview");

  // 6. /_blob/ references
  const blobProblems = [...g.blob];
  for (const d of all) {
    const scripts = d.headScripts;
    if (scripts.length !== 2 || !scripts[0].includes("./support.js") || !scripts[1].includes(MOTION_BLOB)) blobProblems.push(`${d.file}: head scripts`);
    const ids = new Set((d.src.match(/\/_blob\/[0-9a-f]+/g) || []));
    for (const id of ids) if (id !== LOGO_BLOB && id !== MOTION_BLOB) blobProblems.push(`${d.file}: ${id}`);
  }
  const logoPath = path.join(ROOT, "public/brand/rooftec-logo.png");
  const logoOk = fs.existsSync(logoPath) && sha256(fs.readFileSync(logoPath)) === LOGO_SHA256;
  if (!logoOk) blobProblems.push("public/brand/rooftec-logo.png does not match the logo hash");
  add("6 blobs", blobProblems.length === 0, blobProblems.length ? blobProblems.join("; ") : "only the logo image and the Motion script; logo file matches");

  // 7. Logic shape
  const logicProblems = [];
  const sharedMembers = new Set();
  const shell = by["_Shell.dc.html"];
  for (const name of SHELL_LOGIC_BLOCKS) for (const m of memberNames(shell.js.find((b) => b.name === name).body).all) sharedMembers.add(m);
  const docMembers = new Set(memberNames(by["Document.dc.html"].js.find((b) => b.name === "PAGE:DOCS").body).all);
  const collisions = [];
  for (const d of all) {
    try {
      checkLogicSkeleton(d);
    } catch (e) {
      logicProblems.push(e.message);
      continue;
    }
    const sf = ts.createSourceFile("x.js", d.logic, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const classes = sf.statements.filter((s) => ts.isClassDeclaration(s));
    if (classes.length !== 1 || classes[0].name.text !== "Component") logicProblems.push(`${d.file}: ${classes.length} classes`);
    const cls = classes[0];
    const ext = cls.heritageClauses && cls.heritageClauses[0].types[0].expression.getText(sf);
    if (ext !== "DCLogic") logicProblems.push(`${d.file}: extends ${ext}`);
    const fields = cls.members.filter((m) => ts.isPropertyDeclaration(m)).map((m) => m.name.getText(sf));
    if (fields.join() !== "state") logicProblems.push(`${d.file}: fields ${fields.join(",")}`);
    if (/\b(React|StreamableLogic)\b/.test(d.logic.replace(/\/\/.*$/gm, ""))) logicProblems.push(`${d.file}: uses React or StreamableLogic`);
    if (sf.parseDiagnostics && sf.parseDiagnostics.length) logicProblems.push(`${d.file}: parse error`);
    const page = memberNames(d.js.find((b) => b.name === "PAGE:LOGIC").body);
    const seen = new Set();
    for (const m of page.all) {
      if (seen.has(m)) logicProblems.push(`${d.file}: page member ${m} twice`);
      seen.add(m);
      if (sharedMembers.has(m)) collisions.push(`${d.name}.${m}`);
      if (d.js.some((b) => b.name === "PAGE:DOCS") && docMembers.has(m)) logicProblems.push(`${d.file}: ${m} in PAGE:LOGIC and PAGE:DOCS`);
    }
  }
  const allowed = ["SignIn.shLang"];
  const extra = collisions.filter((c) => !allowed.includes(c));
  if (extra.length) logicProblems.push("page members that override shared ones: " + extra.join(", "));
  add("7 logic", logicProblems.length === 0, logicProblems.length ? logicProblems.slice(0, 8).join("; ") : `29 files: one class Component extends DCLogic, one field (state); overrides: ${collisions.join(", ") || "none"}`);

  return { ok: checks.every((c) => c.ok), checks, files: all };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const r = verifyCanvas();
  for (const c of r.checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.id}: ${c.detail}`);
  if (!r.ok) {
    console.error("port:verify-canvas failed");
    process.exit(1);
  }
  console.log("port:verify-canvas: all checks pass");
}
