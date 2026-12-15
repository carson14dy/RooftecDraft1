import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BlobStore, HashMismatchError, localDiskStore, photoKey } from "../../server/blob";
import { s3Store } from "../../server/blob/s3";
import { FAKE_REGION, type FakeBucket, startFakeBucket, TEST_ACCESS_KEY, TEST_SECRET } from "../support/fake-bucket";

// Owner 8 (A28's open item, 2026-12-10): a file the server itself receives (a job file, the model file, a studio file) is stored
// with `put`, and both adapters keep the same contract: the bytes land under the content-addressed key, a second put of the same
// bytes is the same original (never overwritten, never a second version), and bytes that do not match their SHA-256 store nothing.
// The S3 adapter runs against the stand-in bucket (tests/support/fake-bucket.ts), which checks the signature, the checksum and
// if-none-match as S3 does. No network, no AWS account. Every byte is generated.

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const pdf = (n = 3000) => Buffer.concat([Buffer.from("%PDF-1.4\n% synthetic\n", "latin1"), randomBytes(n)]);
const readAll = async (s: NodeJS.ReadableStream) => {
  const parts: Buffer[] = [];
  for await (const p of s) parts.push(p as Buffer);
  return Buffer.concat(parts);
};

let root: string;
let bucket: FakeBucket;
const client = (secret = TEST_SECRET) =>
  new S3Client({
    region: FAKE_REGION,
    endpoint: bucket.url,
    forcePathStyle: true,
    credentials: { accessKeyId: TEST_ACCESS_KEY, secretAccessKey: secret },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "rooftec-blob-contract-"));
  bucket = await startFakeBucket();
});
afterAll(async () => {
  await bucket?.close();
  if (root) rmSync(root, { recursive: true, force: true });
});

const adapters: Array<[string, () => BlobStore]> = [
  ["disk", () => localDiskStore(root)],
  ["s3", () => s3Store({ bucket: bucket.bucket, client: client() })],
];

describe.each(adapters)("owner 8: the blob store's put, %s adapter", (name, make) => {
  const company = randomUUID();
  const area = randomUUID();

  it("stores the whole file under its content-addressed key, and size, stat, read and readHead give it back", async () => {
    const store = make();
    const bytes = pdf();
    const key = await store.put(company, sha(bytes), bytes);
    expect(key).toBe(photoKey(company, sha(bytes)));
    expect(await store.size(key)).toBe(bytes.length);
    expect(await store.stat(key)).toMatchObject({ size: bytes.length, sha256: sha(bytes) });
    expect(sha(await readAll(store.read(key)))).toBe(sha(bytes));
    expect((await store.readHead(key, 8)).toString("latin1")).toBe("%PDF-1.4");
  });

  it("keys a job's file under its area when the job has one", async () => {
    const store = make();
    const bytes = pdf();
    const key = await store.put(company, sha(bytes), bytes, area);
    expect(key).toBe(`companies/${company}/areas/${area}/photos/${sha(bytes).slice(0, 2)}/${sha(bytes)}`);
    expect(await store.size(key)).toBe(bytes.length);
  });

  it("stores the same bytes once: a second put is the same original, not an overwrite or a second version", async () => {
    const store = make();
    const bytes = pdf();
    const first = await store.put(company, sha(bytes), bytes);
    const second = await store.put(company, sha(bytes), bytes);
    expect(second).toBe(first);
    expect(sha(await readAll(store.read(first)))).toBe(sha(bytes));
    if (name === "s3") {
      expect(bucket.objects.get(first)?.puts).toBe(1);
      expect(bucket.log.filter((l) => l.key === first).map((l) => l.status)).toEqual([200, 412]);
    }
  });

  it("refuses bytes that do not match the SHA-256 and stores nothing", async () => {
    const store = make();
    const bytes = pdf();
    const wrong = sha(pdf());
    await expect(store.put(company, wrong, bytes)).rejects.toBeInstanceOf(HashMismatchError);
    expect(await store.size(photoKey(company, wrong))).toBeNull();
    expect(await store.size(photoKey(company, sha(bytes)))).toBeNull();
    if (name === "disk") {
      const partials = join(root, "partial", company);
      expect(existsSync(partials) ? readdirSync(partials) : []).toEqual([]);
    }
  });

  it("refuses a company id that is not a UUID", async () => {
    const bytes = pdf();
    await expect(make().put("../other", sha(bytes), bytes)).rejects.toThrow();
  });
});

describe("owner 8: the S3 adapter's put against the bucket's own checks", () => {
  const company = randomUUID();

  it("sends the SHA-256 and if-none-match: * with the role's signature, so the bucket holds exactly these bytes", async () => {
    const bytes = pdf();
    const key = await s3Store({ bucket: bucket.bucket, client: client() }).put(company, sha(bytes), bytes);
    const held = bucket.objects.get(key)!;
    expect(held.bytes.equals(bytes)).toBe(true);
    expect(held.checksum).toBe(createHash("sha256").update(bytes).digest("base64"));
  });

  it("does not take another object under the key as its own: different bytes there fail the put", async () => {
    const bytes = pdf();
    const key = photoKey(company, sha(bytes));
    const other = pdf();
    bucket.objects.set(key, { bytes: other, checksum: createHash("sha256").update(other).digest("base64"), puts: 1 });
    await expect(s3Store({ bucket: bucket.bucket, client: client() }).put(company, sha(bytes), bytes)).rejects.toThrow(/does not match its SHA-256/);
    expect(bucket.objects.get(key)!.bytes.equals(other)).toBe(true);
  });

  it("passes a refusal on (a role the bucket does not accept): nothing is stored and the caller sees the error", async () => {
    const bytes = pdf();
    await expect(s3Store({ bucket: bucket.bucket, client: client("not-the-role") }).put(company, sha(bytes), bytes)).rejects.toThrow();
    expect(bucket.objects.has(photoKey(company, sha(bytes)))).toBe(false);
  });

  it("a 409 (another PUT of the same file still under way) is tried once more, and a 412 then is the same original", async () => {
    const bytes = pdf();
    const answers: string[] = [];
    const stub = client();
    stub.send = (async (command: unknown) => {
      if (command instanceof PutObjectCommand) {
        const first = answers.filter((a) => a.startsWith("put")).length === 0;
        answers.push(first ? "put 409" : "put 412");
        throw Object.assign(new Error(first ? "conflict" : "precondition"), { name: first ? "ConditionalRequestConflict" : "PreconditionFailed", $metadata: { httpStatusCode: first ? 409 : 412 } });
      }
      if (command instanceof HeadObjectCommand) {
        answers.push("head");
        return { ContentLength: bytes.length, ChecksumSHA256: createHash("sha256").update(bytes).digest("base64"), ChecksumType: "FULL_OBJECT" };
      }
      throw new Error("unexpected command");
    }) as unknown as typeof stub.send;
    const key = await s3Store({ bucket: bucket.bucket, client: stub }).put(company, sha(bytes), bytes);
    expect(key).toBe(photoKey(company, sha(bytes)));
    expect(answers).toEqual(["put 409", "put 412", "head"]);
  });

  it("a 409 twice is passed on, not taken as stored", async () => {
    const bytes = pdf();
    const stub = client();
    let puts = 0;
    stub.send = (async () => {
      puts++;
      throw Object.assign(new Error("conflict"), { name: "ConditionalRequestConflict", $metadata: { httpStatusCode: 409 } });
    }) as unknown as typeof stub.send;
    await expect(s3Store({ bucket: bucket.bucket, client: stub }).put(company, sha(bytes), bytes)).rejects.toThrow(/conflict/);
    expect(puts).toBe(2);
  });

  it("still has no chunk upload: photos keep their upload link", async () => {
    const store = s3Store({ bucket: bucket.bucket, client: client() });
    await expect(store.writePartial(company, randomUUID(), 0, pdf())).rejects.toThrow(/upload link/);
    await expect(store.commitPartial(company, randomUUID(), sha(pdf()))).rejects.toThrow(/upload link/);
  });
});
