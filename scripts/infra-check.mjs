// Reads the OpenTofu setup files in infra/aws/ and fails on anything outside the approved setup (A52; plan 3.3 "Never
// created", 3.5). It needs no AWS credentials and no OpenTofu: it reads the files as text, with a small HCL reader
// that knows blocks, attributes and strings (enough for these files, not a full HCL parser).
//
//   node scripts/infra-check.mjs                  check infra/aws in the current repository
//   node scripts/infra-check.mjs --dir <folder>   check another copy of the folder (the unit test does)
//
// What it fails on:
//   - a resource or data source that is not on the allow-list (a NAT gateway, load balancer, managed database, alarm,
//     container registry, IAM user or access key, ...), a module, or a provisioner;
//   - a security group that opens anything but 80/tcp, 443/tcp and 443/udp, or port 22;
//   - a server whose metadata options are not version 2 only with hop limit 2, whose size is not t4g.small, whose CPU
//     credits are not "standard", or that has a key pair, detailed monitoring or an unencrypted disk;
//   - a bucket without its four public-access blocks, encryption, HTTPS-only rule, lifecycle rule (unfinished uploads
//     cleared after 7 days) and, for photos and backups, versioning; a photo bucket rule other than PUT from the
//     app's own address;
//   - a role statement with "*" as its action, a delete right on the photo or backup bucket, a list right on the photo
//     bucket other than s3:ListBucket on the bucket itself limited by StringLikeIfExists s3:prefix = companies/*, or a GitHub trust that is not this repository's main branch;
//   - a go-live stack that a plain `tofu destroy` could take apart (the required terraform_data guard with prevent_destroy);
//   - files OpenTofu would also read (.tf.json, .tofu, override files), and a state, plan or tfvars file in the folder;
//   - the region default changed, the text us-east-1 anywhere in the folder, a switch that defaults to on;
//   - base-image references in cloud-init.yaml that differ from Dockerfile, ops/postgis/Dockerfile and
//     deploy/docker-compose.yml, or a cloud-init.yaml that does not parse.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parse as parseYaml } from "yaml";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const ALLOWED_RESOURCES = new Set([
  "aws_instance",
  "aws_eip",
  "aws_eip_association",
  "aws_security_group",
  "aws_dlm_lifecycle_policy",
  "aws_s3_bucket",
  "aws_s3_bucket_public_access_block",
  "aws_s3_bucket_server_side_encryption_configuration",
  "aws_s3_bucket_versioning",
  "aws_s3_bucket_policy",
  "aws_s3_bucket_lifecycle_configuration",
  "aws_s3_bucket_cors_configuration",
  "aws_iam_role",
  "aws_iam_instance_profile",
  "aws_iam_role_policy",
  "aws_iam_role_policy_attachment",
  "aws_iam_openid_connect_provider",
  "aws_route53_record",
  "aws_sesv2_email_identity",
  "aws_sesv2_email_identity_mail_from_attributes",
  "aws_budgets_budget",
  "terraform_data", // only go_live_guard, which is required
]);
export const ALLOWED_DATA = new Set([
  "aws_vpc",
  "aws_subnets",
  "aws_ami",
  "aws_caller_identity",
  "aws_iam_policy_document",
  "aws_route53_zone",
]);
const GITHUB_SUB = "repo:carson14dy@295004403/RooftecDraft1@1441473622:ref:refs/heads/main";
const APPROVED_INGRESS = ["80/80/tcp", "443/443/tcp", "443/443/udp"];

// ---------------------------------------------------------------------------------------------------------------
// A small HCL reader: blocks with labels, attributes kept as their raw text.
// ---------------------------------------------------------------------------------------------------------------

class Reader {
  constructor(src) {
    this.s = src;
    this.i = 0;
  }
  eof() {
    return this.i >= this.s.length;
  }
  skipSpace(newlines) {
    for (;;) {
      const c = this.s[this.i];
      if (c === " " || c === "\t" || c === "\r" || (newlines && c === "\n")) this.i++;
      else if (newlines && (c === "#" || (c === "/" && this.s[this.i + 1] === "/"))) this.skipLine();
      else if (c === "/" && this.s[this.i + 1] === "*") {
        const end = this.s.indexOf("*/", this.i + 2);
        this.i = end === -1 ? this.s.length : end + 2;
      } else return;
    }
  }
  skipLine() {
    while (!this.eof() && this.s[this.i] !== "\n") this.i++;
  }
  /** Reads a quoted string starting at the opening quote; returns its inner text. Handles ${ ... } nesting. */
  string() {
    const start = ++this.i;
    while (!this.eof()) {
      const c = this.s[this.i];
      if (c === "\\") this.i += 2;
      else if ((c === "$" || c === "%") && this.s[this.i + 1] === "{") {
        this.i += 2;
        this.nested();
      } else if (c === '"') {
        this.i++;
        return this.s.slice(start, this.i - 1);
      } else this.i++;
    }
    throw new Error("unterminated string");
  }
  /** After "${": skips to the matching "}". */
  nested() {
    let depth = 1;
    while (!this.eof() && depth > 0) {
      const c = this.s[this.i];
      if (c === '"') this.string();
      else {
        if (c === "{") depth++;
        else if (c === "}") depth--;
        this.i++;
      }
    }
  }
  heredoc() {
    const m = /^<<-?([A-Za-z_][\w]*)[ \t]*\r?\n/.exec(this.s.slice(this.i, this.i + 100));
    if (!m) return false;
    const tag = m[1];
    this.i += m[0].length;
    for (;;) {
      if (this.eof()) throw new Error("unterminated heredoc");
      let end = this.s.indexOf("\n", this.i);
      if (end === -1) end = this.s.length;
      const line = this.s.slice(this.i, end).trim();
      this.i = Math.min(end + 1, this.s.length);
      if (line === tag) return true;
    }
  }
  /** An attribute's expression: to the end of the line, unless a bracket is still open. */
  expression() {
    const start = this.i;
    let depth = 0;
    while (!this.eof()) {
      const c = this.s[this.i];
      if (c === '"') this.string();
      else if (c === "<" && this.s[this.i + 1] === "<" && depth === 0 && this.heredoc()) break; // a heredoc ends its attribute
      else if (c === "#" || (c === "/" && this.s[this.i + 1] === "/")) {
        const at = this.i;
        this.skipLine();
        if (depth === 0) return this.s.slice(start, at).trim();
      } else if (c === "\n" && depth === 0) break;
      else {
        if ("([{".includes(c)) depth++;
        else if (")]}".includes(c)) {
          if (depth === 0) break; // the "}" that closes a one-line block: a { b = 1 }
          depth--;
        }
        this.i++;
      }
    }
    return this.s.slice(start, this.i).trim();
  }
  ident() {
    const m = /^[A-Za-z_][\w-]*/.exec(this.s.slice(this.i, this.i + 200));
    if (!m) throw new Error(`expected a name at "${this.s.slice(this.i, this.i + 30).split("\n")[0]}"`);
    this.i += m[0].length;
    return m[0];
  }
  /** The items of a body: blocks ({kind, labels, attrs, blocks}) and attributes, to "}" or the end of the file. */
  body(top) {
    const out = { attrs: {}, blocks: [] };
    for (;;) {
      this.skipSpace(true);
      if (this.eof()) {
        if (top) return out;
        throw new Error("missing }");
      }
      if (this.s[this.i] === "}") {
        if (top) throw new Error("unexpected }");
        this.i++;
        return out;
      }
      const name = this.ident();
      this.skipSpace(false);
      if (this.s[this.i] === "=" && this.s[this.i + 1] !== "=") {
        this.i++;
        this.skipSpace(false);
        out.attrs[name] = this.expression();
        continue;
      }
      const labels = [];
      while (this.s[this.i] !== "{") {
        if (this.s[this.i] === '"') labels.push(this.string());
        else labels.push(this.ident());
        this.skipSpace(false);
        if (this.eof()) throw new Error(`block ${name} has no body`);
      }
      this.i++;
      const inner = this.body(false);
      out.blocks.push({ kind: name, labels, attrs: inner.attrs, blocks: inner.blocks });
    }
  }
}

export function parseHcl(src) {
  return new Reader(src).body(true);
}

const unquote = (raw) => {
  const m = raw === undefined ? null : /^"((?:[^"\\]|\\.)*)"$/.exec(raw.trim());
  return m ? m[1] : null;
};
/** The quoted strings of a list expression, as written. */
const strings = (raw) => (raw === undefined ? [] : [...raw.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]));
const blocksOf = (b, kind) => b.blocks.filter((x) => x.kind === kind);
const one = (b, kind) => blocksOf(b, kind)[0];

/** Splits "a ? b : c" at its top-level ? and :, or returns null. */
function ternary(raw) {
  let depth = 0;
  let q = -1;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      const r = new Reader(raw);
      r.i = i;
      r.string();
      i = r.i - 1;
    } else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (depth === 0 && c === "?" && q === -1) q = i;
    else if (depth === 0 && c === ":" && q !== -1) return [raw.slice(0, q).trim(), raw.slice(q + 1, i).trim(), raw.slice(i + 1).trim()];
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------------------------------------------

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === ".terraform") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out;
}

/** The images the build pulls, from the three files that name them. */
export function expectedImages(root) {
  const read = (f) => readFileSync(join(root, f), "utf8");
  const node = /^ARG NODE_IMAGE=(\S+)/m.exec(read("Dockerfile"))?.[1];
  const postgres = /^FROM (postgres:\S+)/m.exec(read("ops/postgis/Dockerfile"))?.[1];
  const caddy = /^\s*image:\s*(caddy:\S+)/m.exec(read("deploy/docker-compose.yml"))?.[1];
  return { node, postgres, caddy };
}

/**
 * Returns the list of problems with the setup files in `dir` (empty when it is as approved). `root` is the repository
 * that holds the Dockerfiles the first-boot file is compared with.
 */
export function check(dir = join(ROOT, "infra/aws"), root = ROOT) {
  const problems = [];
  const bad = (msg) => problems.push(msg);
  const files = listFiles(dir);

  // Only plain .tf files are read by this check, so no other kind OpenTofu would also read may exist, and no state,
  // plan or variable-values file may be in the folder (tracked files when the folder is in a git checkout).
  for (const f of files) {
    const name = f.slice(f.lastIndexOf("/") + 1);
    if (/\.(tf\.json|tofu|tofu\.json)$/.test(name)) bad(`${rel(dir, f)}: OpenTofu reads this file but this check does not; write .tf files only`);
    if (/(^|_)override\.tf(\.json)?$/.test(name)) bad(`${rel(dir, f)}: override files change other files without showing it`);
  }
  let present = files;
  try {
    const tracked = execFileSync("git", ["-C", dir, "ls-files", "-z", "--full-name", "."], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\0").filter(Boolean);
    if (tracked.length > 0) present = tracked;
  } catch {
    // not a git checkout: the folder itself is checked
  }
  for (const f of present) {
    if (/(\.tfstate(\.[\w-]+)?|\.tfplan|\.tfvars|\.tfvars\.json)$/.test(f)) bad(`${f}: a state, plan or variable-values file must never be in the folder or in git`);
  }

  // The text us-east-1 appears nowhere in the folder (round 31: the region is us-east-2).
  for (const f of files) {
    let text;
    try {
      text = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    if (text.includes("us-east-1")) bad(`${rel(dir, f)}: names us-east-1; the region is us-east-2`);
  }

  // Read every .tf file.
  const resources = [];
  const datas = [];
  const variables = {};
  const locals = {};
  const providers = [];
  const terraform = [];
  const outputs = {};
  for (const f of files.filter((p) => p.endsWith(".tf"))) {
    let top;
    try {
      top = parseHcl(readFileSync(f, "utf8"));
    } catch (e) {
      bad(`${rel(dir, f)}: cannot be read (${e.message})`);
      continue;
    }
    if (Object.keys(top.attrs).length > 0) bad(`${rel(dir, f)}: attributes outside a block`);
    for (const b of top.blocks) {
      const where = rel(dir, f);
      if (b.kind === "resource") resources.push({ ...b, type: b.labels[0], name: b.labels[1], where });
      else if (b.kind === "data") datas.push({ ...b, type: b.labels[0], name: b.labels[1], where });
      else if (b.kind === "variable") variables[b.labels[0]] = b;
      else if (b.kind === "locals") Object.assign(locals, b.attrs);
      else if (b.kind === "provider") providers.push(b);
      else if (b.kind === "terraform") terraform.push(b);
      else if (b.kind === "output") outputs[b.labels[0]] = b;
      else bad(`${where}: a "${b.kind}" block is not part of the approved setup`);
    }
  }

  // Resource and data allow-lists. A module or provisioner is a way to run something the list does not show.
  for (const r of resources) if (!ALLOWED_RESOURCES.has(r.type)) bad(`${r.where}: resource ${r.type}.${r.name} is not on the approved list`);
  for (const d of datas) if (!ALLOWED_DATA.has(d.type)) bad(`${d.where}: data ${d.type}.${d.name} is not on the approved list`);
  const walk = (b, fn) => {
    fn(b);
    b.blocks.forEach((x) => walk(x, fn));
  };
  for (const r of [...resources, ...datas]) walk(r, (x) => x.kind === "provisioner" && bad(`${r.where}: ${r.type}.${r.name} has a provisioner`));
  for (const p of providers) if (p.labels[0] !== "aws") bad(`provider ${p.labels[0]} is not the AWS provider`);
  if (providers.filter((p) => p.labels[0] === "aws").length !== 1) bad("versions.tf: there must be exactly one provider \"aws\" block");
  for (const p of providers) if (p.attrs.alias !== undefined) bad("versions.tf: the provider has an alias; one region only");
  // A region typed into a resource would put it outside us-east-2 without showing in the provider.
  for (const r of [...resources, ...datas]) if (r.attrs.region !== undefined) bad(`${r.where}: ${r.type}.${r.name} sets its own region`);

  const resOf = (type) => resources.filter((r) => r.type === type);
  const usesVar = (raw, name) => raw !== undefined && new RegExp(`\\bvar\\.${name}\\b`).test(inline(raw));
  /** Raw text with local.X replaced by its own text, so a switch hidden in a local is still seen. */
  const inline = (raw, depth = 0) => (depth > 5 ? raw : raw.replace(/\blocal\.(\w+)/g, (m, n) => (locals[n] !== undefined ? `(${inline(locals[n], depth + 1)})` : m)));

  // Variables and their defaults.
  const def = (name) => {
    const raw = variables[name]?.attrs.default;
    return raw === undefined ? undefined : (unquote(raw) ?? raw.trim());
  };
  const resolve = (raw, ctx, depth = 0) => {
    // A small evaluator for names: a string, var.x, local.x, and "a ? b : c" on var.rehearsal.
    if (depth > 8 || raw === undefined) return undefined;
    const t = raw.trim();
    const tern = ternary(t);
    if (tern && tern[0] === "var.rehearsal") return resolve(ctx.rehearsal ? tern[1] : tern[2], ctx, depth + 1);
    const lit = unquote(t);
    if (lit !== null) return lit.replace(/\$\{([^}]*)\}/g, (m, e) => resolve(e, ctx, depth + 1) ?? m);
    let m = /^var\.(\w+)$/.exec(t);
    if (m) return def(m[1]);
    m = /^local\.(\w+)$/.exec(t);
    if (m) return resolve(locals[m[1]], ctx, depth + 1);
    return undefined;
  };

  const expectDefault = (name, want) => {
    if (!variables[name]) return bad(`variables.tf: variable "${name}" is missing`);
    if (def(name) !== want) bad(`variables.tf: variable "${name}" defaults to ${def(name) ?? "nothing"}; it must be ${want}`);
  };
  expectDefault("region", "us-east-2");
  expectDefault("instance_type", "t4g.small");
  expectDefault("disk_size_gb", "40");
  expectDefault("budget_limit_usd", "30");
  expectDefault("domain_name", "rooftecstudio.com");
  expectDefault("app_name", "app");
  for (const sw of ["rehearsal", "create_dns_records", "enable_email"]) expectDefault(sw, "false");
  if (variables.alert_email?.attrs.default !== undefined) bad('variables.tf: "alert_email" must have no default (it is typed into terraform.tfvars)');
  for (const name of Object.keys(variables)) {
    if (/key|secret|password|token/i.test(name)) bad(`variables.tf: variable "${name}" looks like a credential; none belongs here`);
  }

  // versions.tf: OpenTofu version, the provider pinned exactly, default tags.
  const tf = terraform[0];
  const required = unquote(tf?.attrs.required_version);
  if (!required) bad("versions.tf: required_version is missing");
  const aws = tf && one(tf, "required_providers")?.attrs.aws;
  const pinned = aws ? /version\s*=\s*"=\s*(\d+\.\d+\.\d+)"/.exec(aws)?.[1] : undefined;
  if (!pinned) bad('versions.tf: the AWS provider is not pinned to one exact version ("= x.y.z")');
  if (aws && !/source\s*=\s*"hashicorp\/aws"/.test(aws)) bad("versions.tf: the provider source is not hashicorp/aws");
  const awsProvider = providers.find((p) => p.labels[0] === "aws");
  if (!awsProvider) bad("versions.tf: the aws provider block is missing");
  else {
    if (unquote(awsProvider.attrs.region) !== null || !usesVar(awsProvider.attrs.region, "region")) bad("versions.tf: the provider's region must be var.region");
    const tagText = one(awsProvider, "default_tags")?.attrs.tags ?? "";
    if (!/\bProject\s*=/.test(tagText) || !/\bStack\s*=/.test(tagText)) bad("versions.tf: default_tags must set Project and Stack");
  }
  const lockPath = join(dir, ".terraform.lock.hcl");
  if (!existsSync(lockPath)) bad(".terraform.lock.hcl is missing");
  else {
    const lock = readFileSync(lockPath, "utf8");
    if (pinned && !new RegExp(`version\\s*=\\s*"${pinned.replaceAll(".", "\\.")}"`).test(lock)) bad(`.terraform.lock.hcl: not locked at ${pinned}`);
    if (!lock.includes("h1:")) bad(".terraform.lock.hcl: holds no hashes");
  }

  // Security group: 80/tcp, 443/tcp, 443/udp from anywhere, and nothing else.
  const groups = resOf("aws_security_group");
  if (groups.length === 0) bad("network.tf: no security group");
  for (const g of groups) {
    walk(g, (x) => x.kind === "dynamic" && bad(`${g.where}: ${g.name}: a dynamic block (rules must be written out)`));
    if (g.attrs.ingress !== undefined) bad(`${g.where}: ${g.name}: ingress must be written as blocks`);
    const seen = [];
    for (const ing of blocksOf(g, "ingress")) {
      const from = Number(ing.attrs.from_port);
      const to = Number(ing.attrs.to_port);
      const proto = unquote(ing.attrs.protocol);
      if (from <= 22 && to >= 22 && proto !== "udp") bad(`${g.where}: ${g.name}: port 22 is open`);
      seen.push(`${from}/${to}/${proto}`);
      if (!APPROVED_INGRESS.includes(`${from}/${to}/${proto}`)) bad(`${g.where}: ${g.name}: ingress ${from}-${to}/${proto} is not 80/tcp, 443/tcp or 443/udp`);
      const cidrs = strings(ing.attrs.cidr_blocks);
      if (cidrs.length !== 1 || cidrs[0] !== "0.0.0.0/0") bad(`${g.where}: ${g.name}: ingress ${from}/${proto} must be from 0.0.0.0/0 only`);
      for (const extra of ["ipv6_cidr_blocks", "security_groups", "self", "prefix_list_ids"]) {
        if (ing.attrs[extra] !== undefined) bad(`${g.where}: ${g.name}: ingress uses ${extra}`);
      }
    }
    for (const want of APPROVED_INGRESS) if (!seen.includes(want)) bad(`${g.where}: ${g.name}: ingress ${want} is missing`);
    if (seen.length !== new Set(seen).size) bad(`${g.where}: ${g.name}: a duplicate ingress rule`);
  }

  // The server.
  const servers = resOf("aws_instance");
  if (servers.length !== 1) bad(`compute.tf: ${servers.length} aws_instance resources; there must be one`);
  const groupNames = groups.map((g) => g.name);
  for (const s of servers) {
    if (!groupNames.some((n) => s.attrs.vpc_security_group_ids?.replaceAll(/\s/g, "") === `[aws_security_group.${n}.id]`)) bad("compute.tf: vpc_security_group_ids must be exactly the one security group");
    if (s.attrs.force_destroy !== undefined) bad("compute.tf: the server has force_destroy");
    const meta = one(s, "metadata_options");
    if (!meta) bad("compute.tf: no metadata_options");
    else {
      if (unquote(meta.attrs.http_tokens) !== "required") bad("compute.tf: http_tokens must be required (metadata version 2 only)");
      if (meta.attrs.http_put_response_hop_limit !== "2") bad("compute.tf: http_put_response_hop_limit must be 2");
      if (meta.attrs.http_endpoint !== undefined && unquote(meta.attrs.http_endpoint) !== "enabled") bad("compute.tf: http_endpoint must be enabled");
    }
    if (unquote(one(s, "credit_specification")?.attrs.cpu_credits) !== "standard") bad('compute.tf: cpu_credits must be "standard"');
    if (s.attrs.monitoring !== "false") bad("compute.tf: monitoring must be false");
    if (s.attrs.key_name !== undefined) bad("compute.tf: the server has a key pair; there is none (no port 22)");
    if (s.attrs.instance_type !== "var.instance_type" && unquote(s.attrs.instance_type) !== "t4g.small") bad("compute.tf: instance_type must be var.instance_type (default t4g.small)");
    if (!/^data\.aws_ami\.\w+\.id$/.test(s.attrs.ami ?? "")) bad("compute.tf: ami must come from the data lookup");
    if (!/\bami\b/.test(one(s, "lifecycle")?.attrs.ignore_changes ?? "")) bad("compute.tf: lifecycle ignore_changes must include ami");
    if (s.attrs.disable_api_termination === undefined || !usesVar(s.attrs.disable_api_termination, "rehearsal")) bad("compute.tf: disable_api_termination must follow var.rehearsal");
    const root = one(s, "root_block_device");
    if (!root) bad("compute.tf: no root_block_device");
    else {
      if (root.attrs.encrypted !== "true") bad("compute.tf: the disk must be encrypted");
      if (unquote(root.attrs.volume_type) !== "gp3") bad("compute.tf: the disk must be gp3");
      if (!usesVar(root.attrs.delete_on_termination, "rehearsal")) bad("compute.tf: delete_on_termination must follow var.rehearsal");
      if (!usesVar(root.attrs.volume_size, "disk_size_gb")) bad("compute.tf: volume_size must be var.disk_size_gb");
    }
    if (!/cloud-init\.yaml/.test(s.attrs.user_data ?? "")) bad("compute.tf: user_data must be cloud-init.yaml");
  }
  const ami = datas.find((d) => d.type === "aws_ami");
  if (!ami || !strings(ami.attrs.owners).includes("099720109477")) bad("compute.tf: the image must come from Canonical (099720109477)");
  for (const r of [...servers, ...resOf("aws_eip"), ...resOf("aws_eip_association")]) {
    if (r.attrs.count !== undefined || r.attrs.for_each !== undefined) bad(`compute.tf: ${r.type}.${r.name} has a count or for_each; there is exactly one`);
  }
  // The go-live guard: without it a plain destroy of a go-live stack removes everything but the server and the buckets.
  const guards = resOf("terraform_data");
  if (guards.length !== 1 || guards[0].name !== "go_live_guard") bad("compute.tf: exactly one terraform_data, named go_live_guard, is required");
  for (const g of guards) {
    if (g.attrs.count?.replaceAll(/\s/g, "") !== "var.rehearsal?0:1") bad("compute.tf: go_live_guard must have count = var.rehearsal ? 0 : 1");
    if (one(g, "lifecycle")?.attrs.prevent_destroy !== "true") bad("compute.tf: go_live_guard must have lifecycle prevent_destroy = true");
  }
  if (resOf("aws_eip").length !== 1 || resOf("aws_eip_association").length !== 1) bad("compute.tf: one Elastic IP and one association are required");
  const dlm = resOf("aws_dlm_lifecycle_policy");
  if (dlm.length !== 1) bad("compute.tf: one snapshot policy is required");
  for (const p of dlm) {
    if (!usesVar(p.attrs.count, "rehearsal")) bad("compute.tf: the snapshot policy must follow var.rehearsal (none in a rehearsal)");
    const retain = one(one(one(p, "policy_details") ?? { blocks: [] }, "schedule") ?? { blocks: [] }, "retain_rule");
    if (retain?.attrs.count !== "7") bad("compute.tf: the snapshot policy must keep 7");
    // AWS refuses a DLM description outside [0-9A-Za-z _-] (found by Carson's first plan, 2026-12-09).
    const desc = unquote(p.attrs.description ?? "");
    if (desc === null || !/^[0-9A-Za-z _-]+$/.test(desc.replace(/\$\{[^}]*\}/g, "x"))) bad("compute.tf: the snapshot policy description may hold only letters, digits, spaces, hyphens and underscores");
  }

  // Buckets.
  const bucketRes = resOf("aws_s3_bucket");
  const units = [];
  for (const b of bucketRes) {
    if (!usesVar(b.attrs.force_destroy, "rehearsal")) bad(`${b.where}: bucket ${b.name}: force_destroy must follow var.rehearsal`);
    if (b.attrs.for_each === "local.buckets") {
      const keys = [...(locals.buckets ?? "").matchAll(/^\s*(\w+)\s*=/gm)].map((m) => m[1]);
      for (const k of keys) units.push({ label: b.name, key: k, each: true });
    } else if (b.attrs.for_each === undefined) units.push({ label: b.name, key: b.name, each: false });
    else bad(`${b.where}: bucket ${b.name}: for_each must be local.buckets`);
  }
  const keyList = units.map((u) => u.key).sort();
  if (keyList.join(",") !== "backups,deploy,photos") bad(`storage.tf: the buckets are ${keyList.join(", ") || "none"}; they must be photos, backups and deploy`);
  const covers = (r, label) => {
    // A companion resource covers every bucket when it loops over the bucket resource itself (for_each, and the bucket
    // is each.value), or, with no loop, names that resource directly.
    if (r.attrs.for_each !== undefined) return r.attrs.for_each === `aws_s3_bucket.${label}` && /\beach\.value\b/.test(r.attrs.bucket ?? "");
    return new RegExp(`\\baws_s3_bucket\\.${label}\\b`).test(r.attrs.bucket ?? "");
  };
  const companion = (type, label) => resOf(type).filter((r) => covers(r, label));
  for (const label of new Set(units.map((u) => u.label))) {
    const pab = companion("aws_s3_bucket_public_access_block", label)[0];
    if (!pab) bad(`storage.tf: bucket ${label} has no public-access block`);
    else {
      for (const k of ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"]) {
        if (pab.attrs[k] !== "true") bad(`storage.tf: public-access block ${pab.name}: ${k} must be true`);
      }
    }
    const sse = companion("aws_s3_bucket_server_side_encryption_configuration", label)[0];
    const algo = unquote(one(one(sse ?? { blocks: [] }, "rule") ?? { blocks: [] }, "apply_server_side_encryption_by_default")?.attrs.sse_algorithm);
    if (!sse || !["AES256", "aws:kms"].includes(algo)) bad(`storage.tf: bucket ${label} has no encryption`);
    const ver = companion("aws_s3_bucket_versioning", label)[0];
    if (!ver || unquote(one(ver, "versioning_configuration")?.attrs.status) !== "Enabled") bad(`storage.tf: bucket ${label} is not versioned (photos, backups and the deploy package are)`);
    const life = companion("aws_s3_bucket_lifecycle_configuration", label)[0];
    const abort = life && blocksOf(life, "rule").map((r) => one(r, "abort_incomplete_multipart_upload")).find(Boolean);
    if (!life || abort?.attrs.days_after_initiation !== "7") bad(`storage.tf: bucket ${label} has no rule that clears unfinished uploads after 7 days`);
    const pol = companion("aws_s3_bucket_policy", label)[0];
    const docName = /data\.aws_iam_policy_document\.(\w+)(?:\[[^\]]*\])?\.json/.exec(pol?.attrs.policy ?? "")?.[1];
    const doc = datas.find((d) => d.type === "aws_iam_policy_document" && d.name === docName);
    const https = doc && blocksOf(doc, "statement").some((st) => {
      if (unquote(st.attrs.effect) !== "Deny") return false;
      return blocksOf(st, "condition").some(
        (c) => unquote(c.attrs.test) === "Bool" && unquote(c.attrs.variable) === "aws:SecureTransport" && strings(c.attrs.values).join() === "false",
      );
    });
    if (!https) bad(`storage.tf: bucket ${label} has no rule that refuses requests not sent over HTTPS`);
    if (doc && !/\beach\.value\.arn\b|aws_s3_bucket\./.test(doc.blocks.map((st) => st.attrs.resources).join(""))) bad(`storage.tf: the HTTPS rule of ${label} does not name the bucket`);
  }
  const photoCors = resOf("aws_s3_bucket_cors_configuration").filter((r) => /\bphotos\b/.test(r.attrs.bucket ?? "") || r.name === "photos");
  if (resOf("aws_s3_bucket_cors_configuration").length !== 1 || photoCors.length !== 1) bad("storage.tf: exactly one browser (CORS) rule is allowed, on the photo bucket");
  for (const c of photoCors) {
    const rules = blocksOf(c, "cors_rule");
    if (rules.length !== 1) bad("storage.tf: the photo bucket needs exactly one CORS rule");
    for (const r of rules) {
      if (strings(r.attrs.allowed_methods).join() !== "PUT") bad("storage.tf: the photo bucket's CORS rule must allow PUT only");
      const headers = strings(r.attrs.allowed_headers).map((h) => h.toLowerCase());
      if (headers.some((h) => h.includes("*"))) bad("storage.tf: the photo bucket's CORS headers must be listed, not a wildcard");
      for (const h of ["content-type", "x-amz-checksum-sha256", "if-none-match"]) if (!headers.includes(h)) bad(`storage.tf: the photo bucket's CORS rule must allow the ${h} header`);
      if (strings(r.attrs.expose_headers).join() !== "ETag") bad("storage.tf: the photo bucket's CORS rule must expose ETag");
      if (r.attrs.allowed_origins?.replaceAll(/\s/g, "") !== "[local.app_origin]") bad("storage.tf: the photo bucket's CORS origin must be only local.app_origin");
    }
  }
  const origin = (rehearsal) => resolve("local.app_origin", { rehearsal });
  if (origin(false) !== "https://app.rooftecstudio.com") bad(`the app's address is ${origin(false)}; it must be https://app.rooftecstudio.com`);
  if (origin(true) !== "https://rehearsal.rooftecstudio.com") bad(`the rehearsal address is ${origin(true)}; it must be https://rehearsal.rooftecstudio.com`);

  // IAM.
  if (resOf("aws_iam_role_policy").some((r) => !/^data\.aws_iam_policy_document\.\w+(\[0\])?\.json$/.test(r.attrs.policy ?? ""))) {
    bad("iam.tf: every role policy must be an aws_iam_policy_document, so this check can read it");
  }
  for (const r of resOf("aws_iam_role")) {
    if (!/^data\.aws_iam_policy_document\.\w+(\[0\])?\.json$/.test(r.attrs.assume_role_policy ?? "")) bad(`iam.tf: role ${r.name}: the trust policy must be an aws_iam_policy_document`);
  }
  for (const r of resOf("aws_iam_role")) {
    if (r.attrs.managed_policy_arns !== undefined || r.attrs.inline_policy !== undefined || blocksOf(r, "inline_policy").length > 0) bad(`iam.tf: role ${r.name}: managed_policy_arns and inline_policy hide policies from this check`);
  }
  for (const d of datas.filter((x) => x.type === "aws_iam_policy_document")) {
    if (d.attrs.source_policy_documents !== undefined || d.attrs.override_policy_documents !== undefined) bad(`iam.tf: ${d.name}: source_policy_documents and override_policy_documents hide statements from this check`);
  }
  for (const a of resOf("aws_iam_role_policy_attachment")) {
    if (unquote(a.attrs.policy_arn) !== "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore") bad(`iam.tf: ${a.name}: only AmazonSSMManagedInstanceCore may be attached`);
  }
  const statementsOf = (doc) => {
    const out = [];
    for (const b of doc.blocks) {
      if (b.kind === "statement") out.push(b);
      else if (b.kind === "dynamic" && b.labels[0] === "statement") out.push(...blocksOf(b, "content"));
    }
    return out;
  };
  let sawGithubTrust = false;
  const LITERAL_LIST = /^\[\s*(?:"[^"\n]*"\s*,?\s*(?:#[^\n]*)?\s*)*\]$/;
  for (const doc of datas.filter((d) => d.type === "aws_iam_policy_document")) {
    const sts = statementsOf(doc);
    const where = `iam.tf: ${doc.name}`;
    if (doc.blocks.some((b) => b.kind === "dynamic" && b.labels[0] === "statement") && /github/.test(doc.name)) bad(`${where}: a dynamic statement`);
    for (const st of sts) {
      const effect = (unquote(st.attrs.effect) ?? "Allow");
      if (st.attrs.actions !== undefined && !LITERAL_LIST.test(st.attrs.actions)) bad(`${where}: actions must be a literal list of strings`);
      const actions = strings(st.attrs.actions).map((a) => a.toLowerCase());
      if (st.attrs.not_actions !== undefined || st.attrs.not_resources !== undefined) bad(`${where}: not_actions and not_resources are not allowed`);
      if (actions.includes("*")) bad(`${where}: a statement gives "*" as its action`);
      if (effect === "Allow") {
        for (const a of actions) if (/[*?]/.test(a)) bad(`${where}: an Allow statement has the wildcard action ${a}`);
        const resText = st.attrs.resources ?? "";
        const touchesData =
          /\b(photos|backups|deploy)\b/.test(resText) || /arn:aws:s3:::\*/.test(resText) || /"\*"/.test(resText) || /\bfor\s+\w+(\s*,\s*\w+)?\s+in\b/.test(resText) || /\[\s*\*\s*\]|\.\*/.test(resText);
        for (const a of actions) {
          if (/^s3:(delete|putbucket|putlifecycle|putobjectversion)/.test(a) && touchesData) bad(`${where}: ${a} on the photo, backup or deploy bucket (or on every bucket)`);
          if (a === "s3:listbucket" && /\bphotos\b/.test(resText)) {
            // Carson, 2026-11-29: list on the photo bucket itself, only under companies/, so a missing photo answers 404.
            const cond = blocksOf(st, "condition");
            const ok =
              actions.length === 1 &&
              resText.replaceAll(/\s/g, "") === '[aws_s3_bucket.this["photos"].arn]' &&
              cond.length === 1 &&
              unquote(cond[0].attrs.test) === "StringLikeIfExists" &&
              unquote(cond[0].attrs.variable) === "s3:prefix" &&
              strings(cond[0].attrs.values).join() === "companies/*" &&
              LITERAL_LIST.test(cond[0].attrs.values ?? "");
            if (!ok) bad(`${where}: the photo bucket may be listed only as s3:ListBucket on the bucket with the condition StringLikeIfExists s3:prefix = companies/*`);
          }
        }
        if (actions.includes("ssm:sendcommand")) {
          const res = strings(resText).concat(resText.match(/aws_instance\.\w+\.arn/g) ?? []);
          if (!res.some((r) => /aws_instance\.\w+\.arn/.test(r)) || !res.some((r) => r.toLowerCase().endsWith("document/aws-runshellscript")) || res.includes("*")) {
            bad(`${where}: ssm:SendCommand must name this one server and the AWS-RunShellScript document`);
          }
        }
        if (actions.some((a) => a.startsWith("ses:"))) {
          if (!/aws_sesv2_email_identity\.\w+\[0\]\.arn/.test(resText) || actions.some((a) => !["ses:sendemail", "ses:sendrawemail"].includes(a))) bad(`${where}: mail rights are limited to SendEmail and SendRawEmail on the one identity`);
          const from = blocksOf(st, "condition").filter((c) => unquote(c.attrs.variable) === "ses:FromAddress");
          if (from.length !== 1 || unquote(from[0].attrs.test) !== "StringEquals" || from[0].attrs.values?.replaceAll(/\s/g, "") !== "[var.sender_address]") bad(`${where}: mail rights need the condition ses:FromAddress = var.sender_address`);
        }
      }
    }
    // A trust for GitHub: one statement, one action, aud and sub with StringEquals.
    if (sts.some((st) => strings(st.attrs.actions).some((a) => a.toLowerCase() === "sts:assumerolewithwebidentity"))) {
      sawGithubTrust = true;
      const st = sts[0];
      if (sts.length !== 1 || doc.blocks.length !== 1) bad(`${where}: the GitHub trust must hold exactly one statement`);
      if (strings(st.attrs.actions).map((a) => a.toLowerCase()).join() !== "sts:assumerolewithwebidentity") bad(`${where}: the GitHub trust must give only sts:AssumeRoleWithWebIdentity`);
      const cond = (variable) => blocksOf(st, "condition").filter((c) => unquote(c.attrs.variable) === variable);
      const aud = cond("token.actions.githubusercontent.com:aud");
      const sub = cond("token.actions.githubusercontent.com:sub");
      if (aud.length !== 1 || unquote(aud[0].attrs.test) !== "StringEquals" || strings(aud[0].attrs.values).join() !== "sts.amazonaws.com") bad(`${where}: the GitHub trust must require aud sts.amazonaws.com`);
      if (sub.length !== 1 || unquote(sub[0].attrs.test) !== "StringEquals" || strings(sub[0].attrs.values).join() !== GITHUB_SUB) bad(`${where}: the GitHub trust must require sub exactly ${GITHUB_SUB}`);
      if (blocksOf(st, "condition").length !== aud.length + sub.length) bad(`${where}: the GitHub trust has a condition other than aud and sub`);
    }
  }
  if (!sawGithubTrust) bad("iam.tf: no GitHub trust (sts:AssumeRoleWithWebIdentity) was found");
  const oidc = resOf("aws_iam_openid_connect_provider");
  if (oidc.length !== 1 || unquote(oidc[0].attrs.url) !== "https://token.actions.githubusercontent.com") bad("iam.tf: one GitHub OIDC provider at https://token.actions.githubusercontent.com is required");
  if (oidc[0] && !usesVar(oidc[0].attrs.count, "existing_github_oidc_arn")) bad("iam.tf: the OIDC provider must follow var.existing_github_oidc_arn");
  expectDefault("existing_github_oidc_arn", "");
  expectDefault("sender_address", "no-reply@rooftecstudio.com");
  for (const r of resOf("aws_iam_role_policy").filter((p) => /email/.test(p.name))) if (!usesVar(r.attrs.count, "enable_email")) bad("iam.tf: the mail policy must exist only when enable_email is on");
  for (const t of ["aws_sesv2_email_identity", "aws_sesv2_email_identity_mail_from_attributes"]) {
    for (const r of resOf(t)) if (!usesVar(r.attrs.count, "enable_email")) bad(`email.tf: ${r.name} must exist only when enable_email is on`);
  }

  // DNS and email records.
  for (const z of datas.filter((d) => d.type === "aws_route53_zone")) {
    if (!usesVar(z.attrs.count, "create_dns_records")) bad("dns.tf: the zone lookup must follow create_dns_records");
    if (z.attrs.name !== "var.domain_name") bad("dns.tf: the zone is found by var.domain_name");
  }
  let emailRecords = 0;
  for (const r of resOf("aws_route53_record")) {
    if (!usesVar(r.attrs.count, "create_dns_records")) bad(`dns.tf: record ${r.name} must follow create_dns_records`);
    const raw = JSON.stringify([r.attrs.name, r.attrs.records]);
    if (/amazonses|_dmarc|bounce|dkim/.test(raw)) {
      if (!usesVar(r.attrs.count, "enable_email")) bad(`email.tf: record ${r.name} must follow enable_email`);
      emailRecords += Number(/\?\s*(\d+)\s*:/.exec(inline(r.attrs.count ?? ""))?.[1] ?? 0);
    } else if (r.attrs.name !== "local.app_host" || unquote(r.attrs.type) !== "A") bad(`dns.tf: record ${r.name} is not the app's A record`);
  }
  if (emailRecords !== 6) bad(`email.tf: ${emailRecords} email records; the plan has six (3 DKIM, 2 bounce, 1 DMARC)`);

  // Budget.
  const budgets = resOf("aws_budgets_budget");
  if (budgets.length !== 1) bad("budget.tf: one budget is required");
  for (const b of budgets) {
    if (unquote(b.attrs.budget_type) !== "COST" || unquote(b.attrs.time_unit) !== "MONTHLY") bad("budget.tf: a monthly cost budget is required");
    if (!/var\.budget_limit_usd/.test(b.attrs.limit_amount ?? "")) bad("budget.tf: limit_amount must follow var.budget_limit_usd");
    const th = blocksOf(b, "notification").map((n) => `${n.attrs.threshold}/${unquote(n.attrs.notification_type)}/${unquote(n.attrs.threshold_type)}`).sort();
    if (th.join() !== "100/ACTUAL/PERCENTAGE,50/ACTUAL/PERCENTAGE,80/ACTUAL/PERCENTAGE") bad("budget.tf: alerts at 50, 80 and 100 percent of actual spend are required");
    for (const n of blocksOf(b, "notification")) if (n.attrs.subscriber_email_addresses?.replaceAll(/\s/g, "") !== "[var.alert_email]") bad("budget.tf: alerts go to var.alert_email");
  }

  // Outputs: the four GitHub values and the three buckets.
  const gh = outputs.github_values?.attrs.value ?? "";
  for (const k of ["AWS_ROLE_ARN", "AWS_REGION", "EC2_INSTANCE_ID", "DEPLOY_BUCKET"]) if (!new RegExp(`\\b${k}\\s*=`).test(gh)) bad(`outputs.tf: github_values lacks ${k}`);
  for (const k of ["server_address", "server_id", "photo_bucket", "backup_bucket", "deploy_bucket"]) if (!outputs[k]) bad(`outputs.tf: output ${k} is missing`);

  // cloud-init.yaml: it parses, and its base images are the ones the build pins.
  const ciPath = join(dir, "cloud-init.yaml");
  if (!existsSync(ciPath)) bad("cloud-init.yaml is missing");
  else {
    const text = readFileSync(ciPath, "utf8");
    let doc;
    try {
      doc = parseYaml(text);
    } catch (e) {
      bad(`cloud-init.yaml: does not parse (${String(e.message).split("\n")[0]})`);
    }
    if (!text.startsWith("#cloud-config\n")) bad("cloud-init.yaml: must start with #cloud-config");
    if (doc !== undefined && (doc === null || typeof doc !== "object" || Array.isArray(doc))) bad("cloud-init.yaml: must be a mapping");
    const pulls = (Array.isArray(doc?.runcmd) ? doc.runcmd : [])
      .filter((c) => typeof c === "string" && /^docker pull /.test(c))
      .map((c) => c.slice("docker pull ".length).trim())
      .sort();
    let want;
    try {
      const e = expectedImages(root);
      want = [e.node, e.postgres, e.caddy];
      if (want.some((x) => !x)) bad("the base images could not be read from Dockerfile, ops/postgis/Dockerfile and deploy/docker-compose.yml");
      else if (pulls.join("\n") !== [...want].sort().join("\n")) bad(`cloud-init.yaml: pulls ${JSON.stringify(pulls)}; the build pins ${JSON.stringify([...want].sort())}`);
    } catch (e) {
      bad(`the base images could not be read (${e.message})`);
    }
    if (!(Array.isArray(doc?.packages) && ["docker.io", "docker-compose-v2", "docker-buildx", "age", "rclone", "unattended-upgrades"].every((p) => doc.packages.includes(p)))) bad("cloud-init.yaml: packages must include docker.io, docker-compose-v2, docker-buildx, age, rclone and unattended-upgrades");
    if (!/Acquire::Retries\s+"\d+"/.test(String(doc?.apt?.conf ?? ""))) bad("cloud-init.yaml: apt must retry downloads (apt: conf: Acquire::Retries)");
  }

  return problems;
}

const rel = (dir, f) => f.slice(dir.length + 1);

function main(argv) {
  const at = argv.indexOf("--dir");
  const dir = at === -1 ? join(ROOT, "infra/aws") : resolve(argv[at + 1]);
  const problems = check(dir);
  if (problems.length > 0) {
    console.error(`infra check: ${problems.length} problem(s) in ${dir}:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log("infra check: infra/aws is inside the approved setup.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main(process.argv.slice(2));
