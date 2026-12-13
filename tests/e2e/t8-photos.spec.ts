import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type APIRequestContext, type Browser, type BrowserContext, chromium, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { type FakeBucket, roleEnv, startFakeBucket } from "../support/fake-bucket";
import { clientFor } from "./addresses";

// T8 (§19, photo-contract.md, FX12): 20 offline photos survive a restart and upload once each; a half-cut
// upload resumes without a duplicate; a file that is not a photo is refused with a recovery path; photos left
// on a phone when access ends are kept and the Owner recovers them. Needs DATABASE_URL.
//
// Everything runs twice (A52b): on the disk store, where a cut upload resumes from the server's offset, and on the S3
// store, where the phone sends each photo whole to an upload link on a stand-in bucket (a local server that checks the
// link's signature, size and SHA-256 as the bucket will) and a cut upload restarts from the first byte. No real bucket
// is touched; the real one is A53b.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

// Each simulated phone gets its own client address, as behind the production proxy, so sign-in rate limits
// (three per ten seconds per address) never couple these tests to each other or to other files.
const client = clientFor("t8-photos");

interface Member {
  email: string;
  password: string;
  userId: string;
  api: APIRequestContext;
}


async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

async function waitFor(url: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not come up`);
}

function suite(variant: "disk" | "s3") {
  let bucket: FakeBucket | undefined;
  let server: ChildProcess | undefined;
  let baseURL = "";
  let owner: Member;
  let crew: Member;
  let projectId = "";
  let address = "";
  let db: pg.Pool;

  async function signedIn(email: string, password: string, n: number): Promise<APIRequestContext> {
    const ctx = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n) } });
    const res = await ctx.post("/api/auth/sign-in/email", { data: { email, password } });
    expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
    return ctx;
  }

  async function cookiesOf(m: Member) {
    return (await m.api.storageState()).cookies;
  }

  test.beforeAll(async ({ baseURL: base }) => {
    baseURL = base!;
    if (variant === "s3") {
      const port = await freePort();
      baseURL = `http://127.0.0.1:${port}`;
      bucket = await startFakeBucket({ allowedOrigin: baseURL, extraAllowedHeaders: ["x-forwarded-for"] }); // the browser rule names this one page origin; x-forwarded-for is the harness's own header on every request
      // A second server of the same build, on the same database, whose photo store is the stand-in bucket. Its client
      // has a region and nothing else: the stand-in serves the role's credentials, so no key is set anywhere.
      const env: NodeJS.ProcessEnv = { ...process.env, ...roleEnv(bucket), BETTER_AUTH_URL: baseURL, PORT: String(port) };
      for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"]) delete env[k];
      server = spawn("node", ["server/index.js", `--port=${port}`], { env, stdio: "ignore" });
      await waitFor(`${baseURL}/healthz`);
    }
    db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    const stamp = Date.now();
    const ownerEmail = `photos-owner-${stamp}@rooftec.test`;
    const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Photos Roofing", "--email", ownerEmail, "--name", "Photo Owner"], {
      env: { ...process.env, NODE_ENV: "production" },
      encoding: "utf8",
    });
    const token = out.trim().split("\n").at(-1)!;
    const ownerPassword = `E2e-${randomUUID().slice(0, 8)}-pass`;
    const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
    expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: ownerPassword } })).ok()).toBe(true);
    const ownerApi = await signedIn(ownerEmail, ownerPassword, 1);
    owner = { email: ownerEmail, password: ownerPassword, userId: (await (await ownerApi.get("/api/me")).json()).userId, api: ownerApi };

    address = `${stamp % 10000} Shingle Ct`;
    const created = await ownerApi.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Tear-off",
        nextActionDue: "2026-11-20",
        property: { addressLine: address, city: "Sioux Falls", lat: 43.5612, lng: -96.7012, locationSource: "manual_pin" },
      },
    });
    expect(created.ok()).toBe(true);
    projectId = (await created.json()).project.id;

    const crewEmail = `photos-crew-${stamp}@rooftec.test`;
    const invite = await (await ownerApi.post("/api/members", { data: { email: crewEmail, name: "Field Crew", role: "crew" } })).json();
    const crewPassword = `E2e-${randomUUID().slice(0, 8)}-crew`;
    expect((await anon.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: crewPassword } })).ok()).toBe(true);
    await anon.dispose();
    crew = { email: crewEmail, password: crewPassword, userId: invite.member.user_id, api: await signedIn(crewEmail, crewPassword, 2) };
    expect((await ownerApi.post(`/api/projects/${projectId}/crew`, { data: { userId: crew.userId } })).status()).toBe(201);
  });

  test.afterAll(async () => {
    server?.kill();
    await bucket?.close();
    await owner?.api.dispose();
    await crew?.api.dispose();
    await db?.end();
  });

  /** Real JPEGs, drawn in the browser: each one different, none of them a real photo. */
  async function drawnJpegs(page: Page, count: number, prefix: string) {
    const encoded = await page.evaluate(
      async ({ count, prefix }) => {
        const out: string[] = [];
        for (let i = 0; i < count; i++) {
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 480;
          const g = canvas.getContext("2d")!;
          g.fillStyle = `hsl(${(i * 37) % 360} 25% 45%)`;
          g.fillRect(0, 0, 640, 480);
          g.fillStyle = "#fff";
          g.font = "40px sans-serif";
          g.fillText(`${prefix} ${i + 1}`, 60, 250);
          const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/jpeg", 0.85));
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let s = "";
          for (const b of bytes) s += String.fromCharCode(b);
          out.push(btoa(s));
        }
        return out;
      },
      { count, prefix },
    );
    return encoded.map((b, i) => ({ name: `${prefix.toLowerCase().replace(/\s+/g, "-")}-${i + 1}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(b, "base64") }));
  }

  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

  async function serverPhotos(ids?: string[]) {
    const { rows } = await db.query<{ id: string; sha256: string; state: string; evidence_id: string | null; captured_by: string; uploaded_by: string | null }>(
      `select id, sha256, state, evidence_id, captured_by, uploaded_by from photo where project_id = $1 ${ids ? "and id = any($2)" : ""}`,
      ids ? [projectId, ids] : [projectId],
    );
    return rows;
  }

  async function evidenceCount(ids: string[]) {
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from evidence where subject_table = 'photo' and subject_id = any($1)", [ids]);
    return rows[0]!.n;
  }

  async function photoIdsOnPage(page: Page) {
    return page.getByTestId("shot").evaluateAll((els) => els.map((e) => e.getAttribute("data-photo-id")!));
  }

  test("twenty photos taken offline survive a restart and upload once each", async () => {
    test.setTimeout(180_000);
    const profile = mkdtempSync(join(tmpdir(), "rooftec-phone-"));
    const open = (offline: boolean) => chromium.launchPersistentContext(profile, { baseURL, offline, extraHTTPHeaders: client(10) });
    let ctx: BrowserContext = await open(false);
    try {
      await ctx.addCookies(await cookiesOf(crew));
      let page = ctx.pages()[0] ?? (await ctx.newPage());
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: address })).toBeVisible();
      await expect(page.getByText("This page opens offline on this phone")).toBeVisible({ timeout: 20_000 });
      const files = await drawnJpegs(page, 20, "Before work");

      // No connection: the photos are saved on the phone and wait.
      await ctx.setOffline(true);
      await page.locator("#take-photo").setInputFiles(files);
      await expect(page.getByTestId("count-queued")).toContainText("20");
      await expect(page.getByTestId("net")).toContainText("Offline · 20 waiting");
      expect(await serverPhotos()).toHaveLength(0);
      const ids = await photoIdsOnPage(page);
      expect(new Set(ids).size).toBe(20);

      // The browser (the phone) restarts with no connection: the page opens from the phone, the photos are still there.
      await ctx.close();
      ctx = await open(true);
      page = ctx.pages()[0] ?? (await ctx.newPage());
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: address })).toBeVisible();
      await expect(page.getByTestId("count-queued")).toContainText("20");
      expect((await photoIdsOnPage(page)).sort()).toEqual([...ids].sort());

      // The connection returns: each photo uploads once, as one original and one evidence record.
      await ctx.setOffline(false);
      await expect(page.getByTestId("count-synced")).toContainText("20", { timeout: 90_000 });
      let rows = await serverPhotos();
      expect(rows).toHaveLength(20);
      expect(rows.every((r) => r.state === "synced" && r.evidence_id && r.captured_by === crew.userId)).toBe(true);
      expect(new Set(rows.map((r) => r.sha256))).toEqual(new Set(files.map((f) => sha(f.buffer))));
      expect(await evidenceCount(ids)).toBe(20);
      if (variant === "s3") {
        // Each photo went to the bucket once, whole, under its company's folder and its own fingerprint.
        expect(bucket!.log.filter((e) => e.status === 200)).toHaveLength(20);
        expect(bucket!.log.filter((e) => e.status !== 200)).toEqual([]);
        expect([...bucket!.objects.values()].map((o) => o.puts)).toEqual(Array(20).fill(1));
        const company = (await db.query<{ company_id: string }>("select company_id from photo where project_id = $1 limit 1", [projectId])).rows[0]!.company_id;
        expect(new Set(bucket!.objects.keys())).toEqual(new Set(files.map((f) => `companies/${company}/photos/${sha(f.buffer).slice(0, 2)}/${sha(f.buffer)}`)));
      }

      // Retry, and restart once more: still twenty, and the phone keeps them until a backup holds them.
      await page.getByRole("button", { name: "Upload now" }).click();
      await ctx.close();
      ctx = await open(false);
      page = ctx.pages()[0] ?? (await ctx.newPage());
      await page.goto("/crew");
      await expect(page.getByTestId("count-synced")).toContainText("20");
      await expect(page.getByText("Synced, waiting for backup").first()).toBeVisible();
      await page.getByRole("button", { name: "Upload now" }).click();
      await expect(page.getByTestId("count-synced")).toContainText("20");
      rows = await serverPhotos();
      expect(rows).toHaveLength(20);
      expect(await evidenceCount(ids)).toBe(20);
      // The server's count for the stage follows.
      await expect(page.getByTestId("stage-before_work")).toContainText("20 on the server");
      if (variant === "s3") {
        // Still each exactly once: the retries and restarts sent nothing to the bucket again.
        expect(bucket!.log).toHaveLength(20);
        expect([...bucket!.objects.values()].map((o) => o.puts)).toEqual(Array(20).fill(1));
      }
    } finally {
      await ctx.close().catch(() => undefined);
      rmSync(profile, { recursive: true, force: true });
    }
  });

  /** The S3 ending of the cut-upload test: the first send is cut, the bucket keeps nothing, the whole file goes again. */
  async function cutUploadOnLink(browser: Browser) {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL, extraHTTPHeaders: client(11) });
    try {
      await ctx.addCookies(await cookiesOf(crew));
      const page = await ctx.newPage();
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: address })).toBeVisible();

      const big = randomBytes(2_600_000);
      big.set([0xff, 0xd8, 0xff, 0xe0], 0);
      big.set([0xff, 0xd9], big.length - 2);
      // The connection drops on the send to the bucket, and keeps dropping until the test has looked at the photo.
      let cuts = 0;
      let dropping = true;
      const sent: string[] = [];
      await page.route(`${bucket!.url}/**`, async (route) => {
        if (route.request().method() !== "PUT") return route.continue();
        if (dropping) {
          cuts++;
          await route.abort("connectionreset");
        } else {
          sent.push(String(route.request().postDataBuffer()?.length ?? 0));
          await route.continue();
        }
      });
      await page.getByLabel("Stage for the next photo").selectOption("decking_repairs");
      await page.locator("#take-photo").setInputFiles({ name: "decking.jpg", mimeType: "image/jpeg", buffer: big });
      const shot = page.locator('[data-testid="stage-decking_repairs"] [data-testid="shot"]');
      await expect.poll(() => cuts, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
      // Online yet cut: the app is asked once (nothing is there), the failure is counted and the photo waits out a backoff.
      await expect(shot).toHaveAttribute("data-state", "failed", { timeout: 30_000 });
      const id = (await shot.getAttribute("data-photo-id"))!;
      const waiting = await page.evaluate(async (photoId) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open("rooftec");
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        const rec = await new Promise<{ attempts?: number; nextTryAt?: string | null; error?: { next: string } }>((resolve) => {
          const g = db.transaction("photos").objectStore("photos").get(photoId);
          g.onsuccess = () => resolve(g.result);
        });
        return { attempts: rec.attempts, wait: rec.nextTryAt ? Date.parse(rec.nextTryAt) - Date.now() : null, next: rec.error?.next };
      }, id);
      expect(waiting.attempts).toBe(1);
      expect(waiting.next).toBe("retry");
      expect(waiting.wait).toBeGreaterThan(20_000); // the first wait is 30 s
      expect(waiting.wait).toBeLessThanOrEqual(30_000);
      // Nothing of the cut send is kept: no bytes at the server, nothing in the bucket, nothing synced.
      const { rows: half } = await db.query<{ bytes_received: string; state: string }>("select bytes_received, state from photo where id = $1", [id]);
      expect(half[0]).toEqual({ bytes_received: "0", state: "pending" });
      expect([...bucket!.objects.keys()].filter((k) => k.endsWith(sha(big)))).toEqual([]);

      dropping = false;
      await page.getByRole("button", { name: "Upload now" }).click();
      await expect(shot).toHaveAttribute("data-state", "synced", { timeout: 30_000 });
      // The whole file went, from its first byte, and the bucket holds one original.
      expect(sent).toEqual([String(big.length)]);
      const stored = [...bucket!.objects].filter(([k]) => k.endsWith(sha(big)));
      expect(stored).toHaveLength(1);
      expect(stored[0]![1].puts).toBe(1);
      expect(stored[0]![1].bytes.equals(big)).toBe(true);
      expect(await serverPhotos([id])).toEqual([expect.objectContaining({ state: "synced", sha256: sha(big) })]);
      expect(await evidenceCount([id])).toBe(1);
    } finally {
      await ctx.close();
    }
  }

  test(variant === "s3" ? "a half-cut upload restarts from the first byte and still ends as one original" : "a half-cut upload resumes from the server's offset without a duplicate", async ({ browser }) => {
    if (variant === "s3") return cutUploadOnLink(browser);
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL, extraHTTPHeaders: client(11) });
    try {
      await ctx.addCookies(await cookiesOf(crew));
      const page = await ctx.newPage();
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: address })).toBeVisible();

      // A synthetic 2.6 MB JPEG: three 1 MiB chunks.
      const big = randomBytes(2_600_000);
      big.set([0xff, 0xd8, 0xff, 0xe0], 0);
      big.set([0xff, 0xd9], big.length - 2);
      // The connection drops on the second chunk, and keeps dropping (even for the page's own 30-second retry)
      // until the test has looked at the half-received photo.
      const sent: string[] = [];
      const cut: string[] = [];
      let dropping = true;
      await page.route("**/api/photos/*/content", async (route) => {
        const range = route.request().headers()["content-range"] ?? "";
        if (dropping && range.startsWith("bytes 1048576-")) {
          cut.push(range);
          await route.abort("connectionreset");
        } else {
          sent.push(range);
          await route.continue();
        }
      });
      await page.getByLabel("Stage for the next photo").selectOption("decking_repairs");
      await page.locator("#take-photo").setInputFiles({ name: "decking.jpg", mimeType: "image/jpeg", buffer: big });
      const shot = page.locator('[data-testid="stage-decking_repairs"] [data-testid="shot"]');
      // Wait for the cut, then for the photo to fall back to queued with the server's part kept.
      await expect.poll(() => cut.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
      await expect(shot).toHaveAttribute("data-state", "queued", { timeout: 30_000 });
      const id = (await shot.getAttribute("data-photo-id"))!;
      const { rows: half } = await db.query<{ bytes_received: string; state: string }>("select bytes_received, state from photo where id = $1", [id]);
      expect(half[0]).toEqual({ bytes_received: "1048576", state: "pending" });

      dropping = false;
      await page.getByRole("button", { name: "Upload now" }).click();
      await expect(shot).toHaveAttribute("data-state", "synced", { timeout: 30_000 });
      expect(cut.length).toBeGreaterThanOrEqual(1);
      expect(cut.every((r) => r === `bytes 1048576-2097151/${big.length}`)).toBe(true);
      // The first chunk went once; the upload resumed where the server left off.
      expect(sent).toEqual([`bytes 0-1048575/${big.length}`, `bytes 1048576-2097151/${big.length}`, `bytes 2097152-${big.length - 1}/${big.length}`]);
      const rows = await serverPhotos([id]);
      expect(rows).toEqual([expect.objectContaining({ state: "synced", sha256: sha(big) })]);
      expect(await evidenceCount([id])).toBe(1);
    } finally {
      await ctx.close();
    }
  });

  test("on the S3 store a refused send of a changed copy fails as changed on the phone, and the bucket keeps nothing", async ({ browser }) => {
    test.skip(variant !== "s3", "the link path only; the disk path answers hash_mismatch");
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL, extraHTTPHeaders: client(13) });
    try {
      await ctx.addCookies(await cookiesOf(crew));
      const page = await ctx.newPage();
      await page.goto("/crew");
      await expect(page.getByRole("heading", { name: address })).toBeVisible();
      const [file] = await drawnJpegs(page, 1, "Changed copy");
      await ctx.setOffline(true);
      await page.getByLabel("Stage for the next photo").selectOption("underlayment_flashing");
      await page.locator("#take-photo").setInputFiles(file!);
      const shot = page.locator('[data-testid="stage-underlayment_flashing"] [data-testid="shot"]');
      await expect(shot).toHaveAttribute("data-state", "queued");
      const id = (await shot.getAttribute("data-photo-id"))!;
      // The stored original changes on the phone (one byte, same size) after the fingerprint was taken.
      await page.evaluate(async (photoId) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const r = indexedDB.open("rooftec");
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("bytes", "readwrite");
          const st = tx.objectStore("bytes");
          const g = st.get(photoId);
          g.onsuccess = () => {
            const bytes = new Uint8Array(g.result as ArrayBuffer);
            bytes[bytes.length - 3] = bytes[bytes.length - 3]! ^ 0xff;
            st.put(bytes.buffer, photoId);
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }, id);
      const before = bucket!.log.length;
      await ctx.setOffline(false);
      await page.getByRole("button", { name: "Upload now" }).click();
      await expect(shot).toHaveAttribute("data-state", "failed", { timeout: 30_000 });
      await expect(page.getByText(/changed after it was taken/).first()).toBeVisible();
      // The bucket refused the bytes (the link signed the original's SHA-256) and holds nothing for it.
      expect(bucket!.log.slice(before).every((e) => e.status !== 200)).toBe(true);
      expect([...bucket!.objects.keys()].filter((k) => k.endsWith(sha(file!.buffer)))).toEqual([]);
      expect(await serverPhotos([id])).toEqual([expect.objectContaining({ state: "pending" })]);
      expect(await evidenceCount([id])).toBe(0);
    } finally {
      await ctx.close();
    }
  });

  test("a file that is not a photo is refused, and photos left when access ends are kept and recovered", async ({ browser }) => {
    test.setTimeout(120_000);
    const ctx = await browser.newContext({ serviceWorkers: "block", baseURL, extraHTTPHeaders: client(12) });
    try {
      // Crew sign in through the screen and land on today's jobs.
      const page = await ctx.newPage();
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill(crew.email);
      await page.getByLabel("Password", { exact: true }).fill(crew.password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/crew/);
      await expect(page.getByRole("heading", { name: address })).toBeVisible();

      // Not a photo: refused before it is queued, with what to do instead.
      await page.locator("#take-photo").setInputFiles({ name: "estimate.jpg", mimeType: "image/jpeg", buffer: Buffer.from("%PDF-1.7 a quote, not a photo") });
      await expect(page.getByRole("alert")).toContainText("estimate.jpg: not a photo Rooftec takes");
      await expect(page.getByTestId("count-queued")).toContainText("0");

      // The Owner ends the assignment; the next upload is refused and the photo stays on the phone.
      expect((await owner.api.delete(`/api/projects/${projectId}/crew/${encodeURIComponent(crew.userId)}`)).ok()).toBe(true);
      const [file] = await drawnJpegs(page, 1, "Finished roof");
      await page.getByLabel("Stage for the next photo").selectOption("finished_cleanup");
      await page.locator("#take-photo").setInputFiles(file!);
      await expect(page.getByTestId("count-failed")).toContainText("1", { timeout: 30_000 });
      await expect(page.getByText("Kept on this phone")).toBeVisible();
      await expect(page.getByText(/no longer assigned|not assigned/).first()).toBeVisible();
      const kept = page.locator('[data-testid="shot"][data-state="failed"]');
      const id = (await kept.getAttribute("data-photo-id"))!;
      await page.reload();
      await expect(page.getByTestId("count-failed")).toContainText("1");
      expect(await serverPhotos([id])).toEqual([]);

      // The Owner signs in on that phone: the kept photo uploads under the crew member's name.
      await ctx.clearCookies();
      await ctx.addCookies(await cookiesOf(owner));
      await page.goto("/crew");
      await expect(page.getByTestId("count-synced")).toContainText("1", { timeout: 30_000 });
      const rows = await serverPhotos([id]);
      expect(rows).toEqual([expect.objectContaining({ state: "synced", captured_by: crew.userId, uploaded_by: owner.userId, sha256: sha(file!.buffer) })]);
      expect(await evidenceCount([id])).toBe(1);
    } finally {
      await ctx.close();
    }
  });
}

test.describe("disk store", () => {
  test.describe.configure({ mode: "serial" });
  suite("disk");
});

test.describe("S3 store, through upload links to a stand-in bucket (A52b)", () => {
  test.describe.configure({ mode: "serial" });
  suite("s3");
});
