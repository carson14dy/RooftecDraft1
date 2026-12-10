// A52: scripts/infra-check.mjs reads the OpenTofu setup files in infra/aws/ and fails on anything outside the approved
// setup (plan 3.3 "Never created", 3.5). The real folder passes; each mutated copy in a temporary folder must fail.
// Nothing here touches AWS, and no OpenTofu is needed.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

// @ts-expect-error: plain JavaScript module without type declarations
import { ALLOWED_RESOURCES, check, expectedImages, parseHcl } from "../../scripts/infra-check.mjs";

const ROOT = process.cwd();
const REAL = join(ROOT, "infra/aws");
const made: string[] = [];

/** A copy of infra/aws in a temporary folder, with one edit applied to one file. */
function mutated(file: string, edit: (text: string) => string): string[] {
  const base = mkdtempSync(join(tmpdir(), "infra-check-"));
  made.push(base);
  const dir = join(base, "aws");
  cpSync(REAL, dir, { recursive: true, filter: (src) => !src.includes(".terraform/") && !src.endsWith("/.terraform") });
  const before = readFileSync(join(dir, file), "utf8");
  const after = edit(before);
  if (after === before) throw new Error(`the edit changed nothing in ${file}`);
  writeFileSync(join(dir, file), after);
  return check(dir, ROOT) as string[];
}
/** A copy of infra/aws with one extra file. */
function withFile(name: string, text: string): string[] {
  const base = mkdtempSync(join(tmpdir(), "infra-check-"));
  made.push(base);
  const dir = join(base, "aws");
  cpSync(REAL, dir, { recursive: true, filter: (src) => !src.includes(".terraform/") && !src.endsWith("/.terraform") });
  writeFileSync(join(dir, name), text);
  return check(dir, ROOT) as string[];
}
const replace = (from: string | RegExp, to: string) => (t: string) => t.replace(from, to);
const append = (extra: string) => (t: string) => `${t}\n${extra}\n`;

afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

describe("scripts/infra-check.mjs on the real infra/aws", () => {
  it("passes", () => {
    expect(check(REAL, ROOT)).toEqual([]);
  });

  it("the command line passes on the real folder and fails, naming the problem, on a mutated copy", () => {
    const out = execFileSync(process.execPath, ["scripts/infra-check.mjs"], { cwd: ROOT, encoding: "utf8" });
    expect(out).toContain("inside the approved setup");
    const base = mkdtempSync(join(tmpdir(), "infra-check-cli-"));
    made.push(base);
    cpSync(REAL, join(base, "aws"), { recursive: true, filter: (src) => !src.includes(".terraform/") && !src.endsWith("/.terraform") });
    writeFileSync(join(base, "aws/extra.tf"), 'resource "aws_nat_gateway" "x" {}\n');
    const r = spawnSync(process.execPath, ["scripts/infra-check.mjs", "--dir", join(base, "aws")], { cwd: ROOT, encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("aws_nat_gateway.x is not on the approved list");
  });

  it("names every approved resource type, none of them a thing plan 3.3 says is never created", () => {
    for (const t of ALLOWED_RESOURCES as Set<string>) {
      expect(t).not.toMatch(/nat_gateway|_lb|elb|db_instance|rds|cloudwatch|ecr|iam_user|iam_access_key|apprunner|cloudfront|lightsail/);
    }
  });

  it("tags every resource through the provider's default tags and keeps the state file out of git", () => {
    expect(readFileSync(join(REAL, "versions.tf"), "utf8")).toMatch(/default_tags[\s\S]*Project\s*=\s*"rooftec"[\s\S]*Stack\s*=\s*local\.stack/);
    const ignored = execFileSync("git", ["check-ignore", "infra/aws/terraform.tfstate", "infra/aws/terraform.tfvars", "infra/aws/.terraform/x"], { cwd: ROOT, encoding: "utf8" });
    expect(ignored.trim().split("\n")).toHaveLength(3);
  });

  it("the licence list records OpenTofu and the AWS provider at the versions the files pin (W9: MPL-2.0, separate tools)", () => {
    const versions = readFileSync(join(REAL, "versions.tf"), "utf8");
    const tofu = /Checked with OpenTofu (\d+\.\d+\.\d+) and the AWS provider (\d+\.\d+\.\d+)/.exec(versions)!;
    expect(versions).toContain(`required_version = ">= ${tofu[1]}, < `);
    expect(versions).toContain(`version = "= ${tofu[2]}"`);
    const notices = readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
    expect(notices).toContain(`| OpenTofu | ${tofu[1]} | MPL-2.0 |`);
    expect(notices).toContain(`| OpenTofu AWS provider (hashicorp/aws) | ${tofu[2]} | MPL-2.0 |`);
  });

  it("takes the base images from the three files that pin them", () => {
    const e = expectedImages(ROOT);
    expect(e.node).toMatch(/^node:[\w.-]+@sha256:[0-9a-f]{64}$/);
    expect(e.postgres).toMatch(/^postgres:[\w.-]+@sha256:[0-9a-f]{64}$/);
    expect(e.caddy).toMatch(/^caddy:[\w.-]+$/);
  });
});

describe("scripts/infra-check.mjs: the HCL reader", () => {
  it("reads blocks, labels, attributes, nested strings, heredocs and comments", () => {
    const top = parseHcl(`
      # comment
      resource "a_b" "c" {
        x = "has \${var.y["k"]} and \\" quote" // trailing
        list = [
          "one", # note
          "two",
        ]
        t = <<-EOT
          not = "an attribute"
        EOT
        inner { z = 1 }
        /* block comment */
        w = var.r ? 1 : 0
      }
    `);
    const r = top.blocks[0];
    expect(r.labels).toEqual(["a_b", "c"]);
    expect(Object.keys(r.attrs)).toEqual(["x", "list", "t", "w"]);
    expect(r.attrs.list).toMatch(/^\[[\s\S]*"one"[\s\S]*"two"[\s\S]*\]$/);
    expect(r.attrs.t).toContain("<<-EOT");
    expect(r.blocks[0].attrs.z).toBe("1");
    expect(r.attrs.w).toBe("var.r ? 1 : 0");
  });
});

describe("scripts/infra-check.mjs fails on a mutated copy", () => {
  const cases: [string, string, (t: string) => string, RegExp][] = [
    // Things plan 3.3 says are never created, and the allow-list.
    ["a NAT gateway", "network.tf", append('resource "aws_nat_gateway" "x" {}'), /aws_nat_gateway\.x is not on the approved list/],
    ["a load balancer", "network.tf", append('resource "aws_lb" "x" {}'), /aws_lb\.x is not on the approved list/],
    ["a database instance", "storage.tf", append('resource "aws_db_instance" "x" {}'), /aws_db_instance\.x is not on the approved list/],
    ["an IAM user", "iam.tf", append('resource "aws_iam_user" "x" {\n  name = "x"\n}'), /aws_iam_user\.x is not on the approved list/],
    ["an IAM access key", "iam.tf", append('resource "aws_iam_access_key" "x" {}'), /aws_iam_access_key\.x is not on the approved list/],
    ["a CloudWatch alarm", "budget.tf", append('resource "aws_cloudwatch_metric_alarm" "x" {}'), /aws_cloudwatch_metric_alarm\.x is not on the approved list/],
    ["a container registry", "storage.tf", append('resource "aws_ecr_repository" "x" {}'), /aws_ecr_repository\.x is not on the approved list/],
    ["a module", "network.tf", append('module "x" {\n  source = "./x"\n}'), /"module" block/],
    ["a provisioner", "compute.tf", replace("  monitoring = false", '  monitoring = false\n  provisioner "local-exec" {\n    command = "true"\n  }'), /provisioner/],
    // The firewall.
    ["port 22 open", "network.tf", replace(/from_port\s+=\s+80\n(\s+)to_port\s+=\s+80/, "from_port = 22\n$1to_port = 22"), /port 22 is open/],
    ["an extra port", "network.tf", replace("  egress {", '  ingress {\n    from_port   = 8080\n    to_port     = 8080\n    protocol    = "tcp"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n\n  egress {'), /ingress 8080-8080\/tcp is not/],
    ["an IPv6 rule", "network.tf", replace(/(description = "HTTPS"\n)/, '$1    ipv6_cidr_blocks = ["::/0"]\n'), /uses ipv6_cidr_blocks/],
    ["a closed web port", "network.tf", replace(/from_port\s+=\s+80\n(\s+)to_port\s+=\s+80/, "from_port = 81\n$1to_port = 81"), /ingress 80\/80\/tcp is missing|ingress 81-81\/tcp is not/],
    // The server.
    ["metadata tokens optional", "compute.tf", replace('"required"', '"optional"'), /http_tokens must be required/],
    ["hop limit 1", "compute.tf", replace(/http_put_response_hop_limit\s+=\s+2/, "http_put_response_hop_limit = 1"), /hop_limit must be 2/],
    ["unlimited CPU credits", "compute.tf", replace(/cpu_credits\s+=\s+"standard"/, 'cpu_credits = "unlimited"'), /cpu_credits must be "standard"/],
    ["a key pair", "compute.tf", replace("  monitoring = false", '  monitoring = false\n  key_name   = "k"'), /key pair/],
    ["detailed monitoring", "compute.tf", replace("monitoring = false", "monitoring = true"), /monitoring must be false/],
    ["an unencrypted disk", "compute.tf", replace(/encrypted\s+=\s+true/, "encrypted = false"), /disk must be encrypted/],
    ["a termination switch that ignores rehearsal", "compute.tf", replace("disable_api_termination = !var.rehearsal", "disable_api_termination = true"), /disable_api_termination must follow var.rehearsal/],
    ["a server that is swapped when the image changes", "compute.tf", replace("ignore_changes = [ami, user_data, subnet_id]", "ignore_changes = [user_data, subnet_id]"), /ignore_changes must include ami/],
    ["an image that is not Canonical's", "compute.tf", replace("099720109477", "123456789012"), /must come from Canonical/],
    ["a snapshot policy that keeps 8", "compute.tf", replace(/count\s+=\s+7/, "count = 8"), /must keep 7/],
    ["a snapshot policy description AWS refuses", "compute.tf", replace("daily snapshot of the server disk 7 kept", "daily snapshot: the server disk, 7 kept"), /description may hold only letters/],
    ["a snapshot policy in a rehearsal", "compute.tf", replace("count = var.rehearsal ? 0 : 1\n\n  description", "description"), /snapshot policy must follow var.rehearsal/],
    // The buckets.
    ["a bucket missing one public-access block", "storage.tf", replace(/block_public_policy\s+=\s+true/, "block_public_policy = false"), /block_public_policy must be true/],
    ["a bucket missing its lifecycle rule", "storage.tf", (t) => t.replace(/resource "aws_s3_bucket_lifecycle_configuration"[\s\S]*?\n}\n/, ""), /no rule that clears unfinished uploads/],
    ["a lifecycle rule of 8 days", "storage.tf", replace("days_after_initiation = 7", "days_after_initiation = 8"), /clears unfinished uploads after 7 days/],
    ["a bucket missing the HTTPS-only rule", "storage.tf", replace('"aws:SecureTransport"', '"aws:Other"'), /refuses requests not sent over HTTPS/],
    ["a bucket without encryption", "storage.tf", (t) => t.replace(/resource "aws_s3_bucket_server_side_encryption_configuration"[\s\S]*?\n}\n/, ""), /has no encryption/],
    ["a bucket that is not versioned", "storage.tf", replace('status = "Enabled"', 'status = "Suspended"'), /is not versioned/],
    ["a bucket outside the three", "storage.tf", replace(/(\s+deploy\s+=\s+"[^"]+"\n)/, '$1    extra = "x"\n'), /must be photos, backups and deploy/],
    ["a bucket that follows no switch when destroyed", "storage.tf", replace("force_destroy = var.rehearsal", "force_destroy = true"), /force_destroy must follow var.rehearsal/],
    ["a photo rule that allows GET", "storage.tf", replace('allowed_methods = ["PUT"]', 'allowed_methods = ["PUT", "GET"]'), /PUT only/],
    ["a photo rule open to every page", "storage.tf", replace("allowed_origins = [local.app_origin]", 'allowed_origins = ["*"]'), /only local.app_origin/],
    // The roles.
    ["an action of *", "iam.tf", replace('actions   = ["s3:PutObject", "s3:GetObject"]', 'actions   = ["*"]'), /"\*" as its action/],
    ["a wildcard action in an Allow", "iam.tf", replace('actions   = ["s3:GetObject"]', 'actions   = ["s3:Get*"]'), /wildcard action s3:get\*/],
    ["s3:DeleteObject on the photo bucket", "iam.tf", replace('actions   = ["s3:PutObject", "s3:GetObject"]', 'actions   = ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]'), /s3:deleteobject on the photo, backup or deploy bucket/],
    ["s3:DeleteObject on the backup bucket", "iam.tf", replace(/(sid\s+= "BackupsPutGet"\n\s+effect\s+= "Allow"\n\s+actions\s+=\s+)\["s3:PutObject", "s3:GetObject"\]/, '$1["s3:PutObject", "s3:GetObject", "s3:DeleteObject"]'), /s3:deleteobject on the photo, backup or deploy bucket/],
    ["a list right on the photo bucket", "iam.tf", replace('resources = ["${aws_s3_bucket.this["photos"].arn}/*"]', 'actions = ["s3:ListBucket"]\n    resources = [aws_s3_bucket.this["photos"].arn]\n  }\n\n  statement {\n    effect = "Allow"\n    resources = ["${aws_s3_bucket.this["photos"].arn}/*"]'), /may be listed only as s3:ListBucket/],
    ["the photo list right with a wider prefix", "iam.tf", replace('values   = ["companies/*"]', 'values   = ["*"]'), /may be listed only as s3:ListBucket/],
    ["the photo list right with an empty prefix", "iam.tf", replace('values   = ["companies/*"]', 'values   = [""]'), /may be listed only as s3:ListBucket/],
    ["the photo list right with another test", "iam.tf", replace('test     = "StringLikeIfExists"\n      variable = "s3:prefix"', 'test     = "StringEquals"\n      variable = "s3:prefix"'), /may be listed only as s3:ListBucket/],
    ["the photo list right with StringLike alone", "iam.tf", replace('test     = "StringLikeIfExists"\n      variable = "s3:prefix"', 'test     = "StringLike"\n      variable = "s3:prefix"'), /may be listed only as s3:ListBucket/],
    ["the photo list right without the condition", "iam.tf", replace(/\n    condition \{\n      # IfExists[^\n]*\n      test     = "StringLikeIfExists"\n      variable = "s3:prefix"\n      values   = \["companies\/\*"\]\n    \}/, ""), /may be listed only as s3:ListBucket/],
    ["the photo list right on the objects", "iam.tf", replace('resources = [aws_s3_bucket.this["photos"].arn]\n\n    condition', 'resources = ["${aws_s3_bucket.this["photos"].arn}/*"]\n\n    condition'), /may be listed only as s3:ListBucket/],
    ["a second action beside the photo list right", "iam.tf", replace('actions   = ["s3:ListBucket"]\n    resources = [aws_s3_bucket.this["photos"].arn]', 'actions   = ["s3:ListBucket", "s3:ListBucketVersions"]\n    resources = [aws_s3_bucket.this["photos"].arn]'), /may be listed only as s3:ListBucket/],
    ["a role policy written as JSON", "iam.tf", replace("policy = data.aws_iam_policy_document.server.json", 'policy = jsonencode({})'), /must be an aws_iam_policy_document/],
    ["another managed policy", "iam.tf", replace("AmazonSSMManagedInstanceCore", "AdministratorAccess"), /only AmazonSSMManagedInstanceCore/],
    ["a GitHub trust for every branch", "iam.tf", replace("ref:refs/heads/main", "*"), /sub exactly repo:carson14dy@295004403\/RooftecDraft1@1441473622:ref:refs\/heads\/main/],
    ["a GitHub trust in the name form GitHub no longer sends", "iam.tf", replace("repo:carson14dy@295004403/RooftecDraft1@1441473622", "repo:carson14dy/RooftecDraft1"), /sub exactly repo:carson14dy@295004403\/RooftecDraft1@1441473622:ref:refs\/heads\/main/],
    ["a GitHub trust that matches by pattern", "iam.tf", replace(/(test\s+= )"StringEquals"(\n\s+variable = "token.actions.githubusercontent.com:sub")/, '$1"StringLike"$2'), /sub exactly/],
    ["a GitHub trust for another audience", "iam.tf", replace('values   = ["sts.amazonaws.com"]\n    }\n\n    condition', 'values   = ["other"]\n    }\n\n    condition'), /aud sts.amazonaws.com/],
    ["a command to every server", "iam.tf", replace("      aws_instance.app.arn,\n", '      "*",\n'), /ssm:SendCommand must name this one server/],
    ["mail rights on every identity", "iam.tf", replace("aws_sesv2_email_identity.domain[0].arn", '"*"'), /mail rights are limited/],
    ["mail rights with no switch", "iam.tf", replace(/resource "aws_iam_role_policy" "server_email" \{\n  count = var.enable_email \? 1 : 0\n/, 'resource "aws_iam_role_policy" "server_email" {\n'), /mail policy must exist only when enable_email/],
    // Settings.
    ["the region default changed", "variables.tf", replace(/default\s+=\s+"us-east-2"/, 'default = "eu-west-1"'), /"region" defaults to eu-west-1/],
    ["the text us-east-1 in a comment", "network.tf", append("# us-east-1"), /names us-east-1/],
    ["the text us-east-1 in the first-boot file", "cloud-init.yaml", append("# us-east-1"), /names us-east-1/],
    ["a larger server", "variables.tf", replace('default     = "t4g.small"', 'default     = "t4g.medium"'), /"instance_type" defaults to t4g.medium/],
    ["a server size typed into the server", "compute.tf", replace("instance_type          = var.instance_type", 'instance_type          = "t4g.large"'), /instance_type must be var.instance_type/],
    ["rehearsal on by default", "variables.tf", replace(/(variable "rehearsal"[\s\S]*?default\s+=\s+)false/, "$1true"), /"rehearsal" defaults to true/],
    ["create_dns_records on by default", "variables.tf", replace(/(variable "create_dns_records"[\s\S]*?default\s+=\s+)false/, "$1true"), /"create_dns_records" defaults to true/],
    ["enable_email on by default", "variables.tf", replace(/(variable "enable_email"[\s\S]*?default\s+=\s+)false/, "$1true"), /"enable_email" defaults to true/],
    ["an alert email typed as a default", "variables.tf", replace(/(variable "alert_email" \{\n)/, '$1  default = "x@example.com"\n'), /"alert_email" must have no default/],
    ["a provider that is not pinned exactly", "versions.tf", replace('version = "= 6.74.0"', 'version = "~> 6.74"'), /not pinned to one exact version/],
    ["a lock file for another version", ".terraform.lock.hcl", replace('version     = "6.74.0"', 'version     = "6.73.0"'), /not locked at 6.74.0/],
    // DNS, email and budget.
    ["a DNS zone lookup with no switch", "dns.tf", replace("count = var.create_dns_records ? 1 : 0\n\n  name ", "name "), /zone lookup must follow create_dns_records/],
    ["an app record with another name", "dns.tf", replace("name    = local.app_host", 'name    = "app.example.com"'), /is not the app's A record/],
    ["five email records", "email.tf", replace("count = local.email_records ? 3 : 0", "count = local.email_records ? 2 : 0"), /5 email records; the plan has six/],
    ["a budget that alerts at 90", "budget.tf", replace("threshold                  = 80", "threshold                  = 90"), /alerts at 50, 80 and 100 percent/],
    ["a budget on forecast", "budget.tf", replace(/notification_type\s+=\s+"ACTUAL"/, 'notification_type = "FORECASTED"'), /alerts at 50, 80 and 100 percent/],
    ["a missing GitHub value", "outputs.tf", replace("DEPLOY_BUCKET   = aws_s3_bucket.this", "OTHER = aws_s3_bucket.this"), /github_values lacks DEPLOY_BUCKET/],
    // The first-boot file.
    ["a node image digest that differs from the Dockerfile", "cloud-init.yaml", replace(/(node:26\.13\.0-trixie-slim@sha256:)[0-9a-f]{8}/, "$100000000"), /cloud-init\.yaml: pulls/],
    ["a postgres digest that differs from the Dockerfile", "cloud-init.yaml", replace(/(postgres:18\.7-trixie@sha256:)[0-9a-f]{8}/, "$100000000"), /cloud-init\.yaml: pulls/],
    ["a caddy tag that differs from the Compose file", "cloud-init.yaml", replace("caddy:2.11.9-alpine", "caddy:2.11.8-alpine"), /cloud-init\.yaml: pulls/],
    ["a missing image pull", "cloud-init.yaml", replace(/  - docker pull caddy:[^\n]*\n/, ""), /cloud-init\.yaml: pulls/],
    ["a first-boot file that does not parse", "cloud-init.yaml", append("bad: [unclosed\n  - : :"), /does not parse/],
    ["a first-boot file without its first line", "cloud-init.yaml", replace("#cloud-config\n", "# cloud config\n"), /must start with #cloud-config/],
    ["a first-boot file that is not a mapping", "cloud-init.yaml", () => "#cloud-config\n- a\n- b\n", /must be a mapping/],
    // Review round (A52 fixes).
    ["a go-live stack with no guard against destroy", "compute.tf", (t) => t.replace(/resource "terraform_data" "go_live_guard"[\s\S]*?\n}\n/, ""), /exactly one terraform_data, named go_live_guard, is required/],
    ["a guard that is always on (it would block the rehearsal's one destroy)", "compute.tf", replace('resource "terraform_data" "go_live_guard" {\n  count = var.rehearsal ? 0 : 1', 'resource "terraform_data" "go_live_guard" {\n  count = 1'), /go_live_guard must have count = var.rehearsal \? 0 : 1/],
    ["a guard that does not prevent destroy", "compute.tf", replace("prevent_destroy = true", "prevent_destroy = false"), /prevent_destroy = true/],
    ["a second terraform_data", "compute.tf", append('resource "terraform_data" "other" {}'), /exactly one terraform_data/],
    ["a mail right with no sender condition", "iam.tf", replace('"ses:FromAddress"', '"ses:Other"'), /ses:FromAddress = var.sender_address/],
    ["a sender address outside the default", "variables.tf", replace('default     = "no-reply@rooftecstudio.com"', 'default     = "other@rooftecstudio.com"'), /"sender_address" defaults to/],
    ["a delete right for the deploy role", "iam.tf", replace('actions   = ["s3:PutObject"]', 'actions   = ["s3:PutObject", "s3:DeleteObject"]'), /s3:deleteobject on the photo, backup or deploy bucket/],
    ["a delete right in capital letters", "iam.tf", replace('actions   = ["s3:PutObject"]', 'actions   = ["S3:DELETEOBJECT"]'), /s3:deleteobject on the photo, backup or deploy bucket/],
    ["a ? wildcard in an action", "iam.tf", replace('actions   = ["s3:GetObject"]', 'actions   = ["s3:Get?bject"]'), /wildcard action s3:get\?bject/],
    ["a delete right on every bucket by ARN", "iam.tf", replace('actions   = ["s3:PutObject"]\n    resources = ["${aws_s3_bucket.this["deploy"].arn}/*"]', 'actions   = ["s3:DeleteObject"]\n    resources = ["arn:aws:s3:::*"]'), /s3:deleteobject on the photo, backup or deploy bucket/],
    ["a delete right on a resource built by a for expression", "iam.tf", replace('actions   = ["s3:PutObject"]\n    resources = ["${aws_s3_bucket.this["deploy"].arn}/*"]', 'actions   = ["s3:DeleteObject"]\n    resources = [for b in aws_s3_bucket.this : "${b.arn}/*"]'), /s3:deleteobject on the photo, backup or deploy bucket/],
    ["actions that are not a literal list", "iam.tf", replace('actions   = ["s3:PutObject"]', 'actions   = concat(["s3:PutObject"], ["s3:DeleteObject"])'), /actions must be a literal list of strings/],
    ["a policy document that pulls in another", "iam.tf", replace('data "aws_iam_policy_document" "deploy" {', 'data "aws_iam_policy_document" "deploy" {\n  source_policy_documents = [data.aws_iam_policy_document.server.json]'), /source_policy_documents and override_policy_documents/],
    ["an override policy document", "iam.tf", replace('data "aws_iam_policy_document" "deploy" {', 'data "aws_iam_policy_document" "deploy" {\n  override_policy_documents = []'), /source_policy_documents and override_policy_documents/],
    ["a managed policy list on a role", "iam.tf", replace('resource "aws_iam_role" "deploy" {', 'resource "aws_iam_role" "deploy" {\n  managed_policy_arns = ["arn:aws:iam::aws:policy/AdministratorAccess"]'), /managed_policy_arns and inline_policy/],
    ["an inline policy on a role", "iam.tf", replace('resource "aws_iam_role" "deploy" {', 'resource "aws_iam_role" "deploy" {\n  inline_policy {\n    name = "x"\n  }'), /managed_policy_arns and inline_policy/],
    ["a command to every server, written in other letters", "iam.tf", (t) => t.replace(/actions\s+= \["ssm:SendCommand"\]/, 'actions = ["SSM:sendcommand"]').replace("      aws_instance.app.arn,\n", '      "*",\n'), /ssm:SendCommand must name this one server/],
    ["a GitHub trust with a second statement", "iam.tf", replace('data "aws_iam_policy_document" "github_trust" {', 'data "aws_iam_policy_document" "github_trust" {\n  statement {\n    effect  = "Allow"\n    actions = ["sts:AssumeRole"]\n    principals {\n      type        = "AWS"\n      identifiers = ["*"]\n    }\n  }\n'), /exactly one statement/],
    ["a GitHub trust written in other letters with a loose subject", "iam.tf", (t) => t.replace('actions = ["sts:AssumeRoleWithWebIdentity"]', 'actions = ["STS:ASSUMEROLEWITHWEBIDENTITY"]').replace("ref:refs/heads/main", "*"), /sub exactly/],
    ["an OIDC provider that ignores existing_github_oidc_arn", "iam.tf", replace('count = var.existing_github_oidc_arn == "" ? 1 : 0\n\n  url', "url"), /must follow var.existing_github_oidc_arn/],
    // Hardening of the checker itself.
    ["a dynamic block in the security group", "network.tf", replace("  egress {", '  dynamic "ingress" {\n    for_each = [22]\n    content {\n      from_port   = ingress.value\n      to_port     = ingress.value\n      protocol    = "tcp"\n      cidr_blocks = ["0.0.0.0/0"]\n    }\n  }\n\n  egress {'), /a dynamic block/],
    ["a server in another security group", "compute.tf", replace("vpc_security_group_ids = [aws_security_group.web.id]", 'vpc_security_group_ids = ["sg-12345678"]'), /vpc_security_group_ids must be exactly the one security group/],
    ["a second security group on the server", "compute.tf", replace("vpc_security_group_ids = [aws_security_group.web.id]", 'vpc_security_group_ids = [aws_security_group.web.id, "sg-12345678"]'), /vpc_security_group_ids must be exactly/],
    ["a second provider block", "versions.tf", append('provider "aws" {\n  region = "us-west-2"\n}'), /exactly one provider "aws" block/],
    ["an aliased provider", "versions.tf", replace("provider \"aws\" {", 'provider "aws" {\n  alias = "other"'), /provider has an alias/],
    ["a region typed into a bucket", "storage.tf", replace("bucket = each.value\n", 'bucket = each.value\n  region = "us-west-2"\n'), /sets its own region/],
    ["a region typed into a data source", "network.tf", replace("data \"aws_vpc\" \"default\" {", 'data "aws_vpc" "default" {\n  region = "us-west-2"'), /sets its own region/],
    ["force_destroy on the server", "compute.tf", replace("  monitoring = false", "  monitoring = false\n  force_destroy = true"), /server has force_destroy/],
    ["a count on the Elastic IP", "compute.tf", replace('resource "aws_eip" "app" {', 'resource "aws_eip" "app" {\n  count = 2'), /aws_eip\.app has a count or for_each/],
    ["a for_each on the server", "compute.tf", replace('resource "aws_instance" "app" {', 'resource "aws_instance" "app" {\n  for_each = toset(["a"])'), /aws_instance\.app has a count or for_each/],
    // The first-boot file and the photo bucket's browser rule.
    ["a first-boot file without the buildx plugin", "cloud-init.yaml", replace("  - docker-buildx\n", ""), /packages must include/],
    ["a first-boot file with no apt retries", "cloud-init.yaml", replace(/apt:\n  conf: \|\n    Acquire::Retries "5";\n\n/, ""), /apt must retry downloads/],
    ["a photo rule with a wildcard header", "storage.tf", replace(/allowed_headers = \[[^\]]*\]/, 'allowed_headers = ["*"]'), /listed, not a wildcard/],
    ["a photo rule without the content-type header", "storage.tf", replace('      "content-type",\n', ""), /must allow the content-type header/],
    ["a photo rule without the checksum header", "storage.tf", replace('      "x-amz-checksum-sha256",\n', ""), /must allow the x-amz-checksum-sha256 header/],
    ["a photo rule that does not expose ETag", "storage.tf", replace('expose_headers  = ["ETag"]', 'expose_headers  = []'), /must expose ETag/],
  ];

  it.each(cases)("%s", (_name, file, edit, message) => {
    const problems = mutated(file, edit);
    expect(problems.length, "no problem found").toBeGreaterThan(0);
    expect(problems.join("\n")).toMatch(message);
  });
});

describe("scripts/infra-check.mjs fails on a file that does not belong in the folder", () => {
  it.each([
    ["a plan file", "stack.tfplan", /state, plan or variable-values file/],
    ["a state file", "terraform.tfstate", /state, plan or variable-values file/],
    ["a state backup", "terraform.tfstate.backup", /state, plan or variable-values file/],
    ["a variable-values file", "terraform.tfvars", /state, plan or variable-values file/],
    ["a variable-values file in JSON", "terraform.tfvars.json", /state, plan or variable-values file/],
    ["a .tf.json file", "extra.tf.json", /write .tf files only/],
    ["a .tofu file", "extra.tofu", /write .tf files only/],
    ["a .tofu.json file", "extra.tofu.json", /write .tf files only/],
    ["an override file", "override.tf", /override files/],
    ["a named override file", "iam_override.tf", /override files/],
  ] as const)("%s", (name, file, message) => {
    expect(withFile(file, "").join("\n")).toMatch(message);
  });

  it("the tracked files of infra/aws include no state, plan or variable-values file", () => {
    const tracked = execFileSync("git", ["ls-files", "infra/aws"], { cwd: ROOT, encoding: "utf8" });
    expect(tracked).not.toMatch(/\.(tfstate|tfplan)(\.|$)|\.tfvars(\.json)?$/);
    expect(execFileSync("git", ["check-ignore", "infra/aws/x.tfplan", "infra/aws/x.tfvars.json"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n")).toHaveLength(2);
  });
});
