import { createHash, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { CONSTANTS } from "@rooftec/domain/server";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";

import { blobStoreFromEnv } from "../../server/blob";
import { s3Store, sha256ToBase64, uploadLinkLifeSeconds } from "../../server/blob/s3";

// A52b: the S3 adapter against a stand-in client, with no network. The link is for one object, one method, one size
// and one SHA-256, and it ends after PHO-5; the company part of the key comes from the caller (the session), never
// from the request; confirm's stat reads the bucket's own checksum, or reads the object back when it gives none.

const company = randomUUID();
const bytes = Buffer.from("a stand-in photo, not a real one");
const sha = createHash("sha256").update(bytes).digest("hex");

/** A real client with test-only static credentials, so presigning runs without network. Its send() is the fake. */
function fakeClient(send: (command: unknown) => Promise<unknown> | unknown = () => Promise.reject(new Error("no network"))) {
  const client = new S3Client({
    region: "us-east-2",
    credentials: { accessKeyId: "AKIATESTONLY", secretAccessKey: "unit-test-only", sessionToken: "unit-test-session" },
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  client.send = (async (command: unknown) => send(command)) as unknown as typeof client.send;
  return client;
}

describe("A52b: the upload link", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  const store = s3Store({ bucket: "rooftec-photos-test", client: fakeClient(), now: () => now });
  const link = () => store.uploadLink!({ companyId: company, sha256: sha, sizeBytes: bytes.length, mime: "image/jpeg" });

  it("is a PUT for exactly one object: the company's folder, then the photo's SHA-256", async () => {
    const { url, method } = await link();
    const u = new URL(url);
    expect(method).toBe("PUT");
    expect(decodeURIComponent(u.pathname).replace(/^\/rooftec-photos-test/, "")).toBe(`/companies/${company}/photos/${sha.slice(0, 2)}/${sha}`);
    expect(u.host).toMatch(/s3\.us-east-2\.amazonaws\.com$/);
    expect(u.searchParams.get("x-id")).toBe("PutObject");
  });

  it("signs the size, the type and the SHA-256 as headers, so the bucket refuses other bytes", async () => {
    const out = await link();
    const signed = new URL(out.url).searchParams.get("X-Amz-SignedHeaders")!.split(";");
    expect(signed).toEqual(expect.arrayContaining(["content-length", "content-type", "host", "if-none-match", "x-amz-checksum-sha256"]));
    // Not hoisted into the query string, where the bucket would not enforce it.
    expect([...new URL(out.url).searchParams.keys()].map((k) => k.toLowerCase())).not.toContain("x-amz-checksum-sha256");
    // No library-added CRC32 that the phone could not send.
    expect(out.url.toLowerCase()).not.toContain("crc32");
    expect(out.headers).toEqual({ "content-type": "image/jpeg", "x-amz-checksum-sha256": Buffer.from(sha, "hex").toString("base64"), "if-none-match": "*" });
    expect(out.headers["x-amz-checksum-sha256"]).toBe(sha256ToBase64(sha));
    expect(out.contentLength).toBe(bytes.length);
  });

  it("ends after the link's life, PHO-5 (15 minutes), read from the constants page", async () => {
    const out = await link();
    expect(CONSTANTS["PHO-5"].linkLifeSeconds).toBe("900");
    expect(uploadLinkLifeSeconds()).toBe(900);
    expect(new URL(out.url).searchParams.get("X-Amz-Expires")).toBe("900");
    expect(out.expiresAt).toBe("2026-11-29T12:15:00.000Z");
  });

  it("builds the key from the company it is given and refuses what is not a company id or a SHA-256", async () => {
    const other = randomUUID();
    const a = await store.uploadLink!({ companyId: other, sha256: sha, sizeBytes: 10, mime: "image/jpeg" });
    expect(decodeURIComponent(new URL(a.url).pathname)).toContain(`/companies/${other}/photos/`);
    expect(decodeURIComponent(new URL(a.url).pathname)).not.toContain(company);
    await expect(store.uploadLink!({ companyId: "../other", sha256: sha, sizeBytes: 10, mime: "image/jpeg" })).rejects.toThrow(/UUID/);
    await expect(store.uploadLink!({ companyId: company, sha256: "../etc", sizeBytes: 10, mime: "image/jpeg" })).rejects.toThrow(/sha256/);
  });

  it("carries the session credentials' token, never a key of its own in the app", async () => {
    const u = new URL((await link()).url);
    expect(u.searchParams.get("X-Amz-Security-Token")).toBe("unit-test-session");
  });
});

describe("A52b: confirm reads the object back from the bucket (stat)", () => {
  const head = (extra: Record<string, unknown>) => (command: unknown) => {
    if (command instanceof HeadObjectCommand) {
      // The app asks for the checksum.
      expect(command.input.ChecksumMode).toBe("ENABLED");
      return { ContentLength: bytes.length, ...extra };
    }
    if (command instanceof GetObjectCommand) return { Body: Readable.from([bytes]) };
    throw new Error("unexpected command");
  };

  it("uses the bucket's own SHA-256 when HeadObject returns one, without reading the object", async () => {
    let reads = 0;
    const client = fakeClient((c) => {
      if (c instanceof GetObjectCommand) reads++;
      return head({ ChecksumSHA256: sha256ToBase64(sha), ChecksumType: "FULL_OBJECT" })(c);
    });
    const found = await s3Store({ bucket: "b", client }).stat("k");
    expect(found).toEqual({ size: bytes.length, sha256: sha, source: "bucket" });
    expect(reads).toBe(0);
  });

  it("reads the object back and hashes it when the bucket returns no checksum, or only a composite one", async () => {
    for (const extra of [{}, { ChecksumSHA256: "AAAA", ChecksumType: "COMPOSITE" }]) {
      const found = await s3Store({ bucket: "b", client: fakeClient(head(extra)) }).stat("k");
      expect(found).toEqual({ size: bytes.length, sha256: sha, source: "read_back" });
    }
  });

  it("answers null for a missing object and passes other errors on", async () => {
    const missing = fakeClient(() => Promise.reject(Object.assign(new Error("nf"), { name: "NotFound", $metadata: { httpStatusCode: 404 } })));
    expect(await s3Store({ bucket: "b", client: missing }).stat("k")).toBeNull();
    expect(await s3Store({ bucket: "b", client: missing }).size("k")).toBeNull();
    // With ListBucket on companies/ a missing object is 404. A 403 is a real denial and is not "missing".
    const denied = fakeClient(() => Promise.reject(Object.assign(new Error("denied"), { name: "Forbidden", $metadata: { httpStatusCode: 403 } })));
    await expect(s3Store({ bucket: "b", client: denied }).stat("k")).rejects.toThrow(/denied/);
    await expect(s3Store({ bucket: "b", client: denied }).size("k")).rejects.toThrow(/denied/);
    const broken = fakeClient(() => Promise.reject(Object.assign(new Error("boom"), { name: "InternalError", $metadata: { httpStatusCode: 500 } })));
    await expect(s3Store({ bucket: "b", client: broken }).stat("k")).rejects.toThrow(/boom/);
  });

  it("reads the first bytes with a range, and streams the object", async () => {
    const seen: Array<string | undefined> = [];
    const client = fakeClient((c) => {
      if (c instanceof GetObjectCommand) {
        seen.push(c.input.Range);
        return { Body: Readable.from([bytes]) };
      }
      throw new Error("unexpected");
    });
    const store = s3Store({ bucket: "b", client });
    expect(await store.readHead("k", 12)).toEqual(bytes);
    const parts: Buffer[] = [];
    for await (const part of store.read("k")) parts.push(part as Buffer);
    expect(Buffer.concat(parts)).toEqual(bytes);
    expect(seen).toEqual(["bytes=0-11", undefined]);
  });

  it("keeps no partial upload: a cut upload starts again from the first byte", async () => {
    const store = s3Store({ bucket: "b", client: fakeClient() });
    expect(await store.partialSize(company, randomUUID())).toBe(0);
    await expect(store.writePartial(company, randomUUID(), 0, bytes)).rejects.toThrow(/upload link/);
  });
});

describe("A52b: the store is chosen by PHOTO_BUCKET", () => {
  it("is S3 when PHOTO_BUCKET is set (region from AWS_REGION) and the disk otherwise", () => {
    expect(blobStoreFromEnv({ PHOTO_BUCKET: "rooftec-photos", AWS_REGION: "us-east-2" }).kind).toBe("s3");
    expect(blobStoreFromEnv({ BLOB_DIR: "/tmp/nowhere" }).kind).toBe("disk");
    expect(blobStoreFromEnv({ PHOTO_BUCKET: "", BLOB_DIR: "/tmp/nowhere" }).kind).toBe("disk");
    expect(blobStoreFromEnv({}).uploadLink).toBeUndefined();
  });

  it("needs a region for the bucket", () => {
    expect(() => blobStoreFromEnv({ PHOTO_BUCKET: "rooftec-photos" })).toThrow(/AWS_REGION/);
  });
});

describe("A52b: no stored AWS key (the library falls through to the server's role)", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : [path];
    });
  const names = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"];
  const watched = ["deploy/docker-compose.yml", "deploy/.env.example", ...files("server")];

  it("watches the Compose file, the example secret file and every file under server/", () => {
    expect(watched).toEqual(expect.arrayContaining(["deploy/docker-compose.yml", "deploy/.env.example", "server/blob/s3.ts", "server/photos.ts"]));
  });

  it.each(names)("%s appears in none of them", (name) => {
    const hits = watched.filter((file) => readFileSync(file, "utf8").includes(name));
    expect(hits).toEqual([]);
  });

  it("the S3 client is made with a region and no credentials option", () => {
    const text = readFileSync("server/blob/s3.ts", "utf8");
    const made = text.slice(text.indexOf("new S3Client("), text.indexOf("});", text.indexOf("new S3Client(")));
    expect(made).toContain("region");
    expect(made).not.toMatch(/credentials|accessKey|secretAccessKey/i);
  });
});

describe("Sample 2: delete removes every version of the one key", () => {
  const key = `companies/${company}/photos/${sha.slice(0, 2)}/${sha}`;
  it("lists the key's versions, deletes each version and delete marker by id, and leaves keys that only share the prefix", async () => {
    const sent: { name: string; input: any }[] = [];
    const client = fakeClient((command: any) => {
      const name = command.constructor.name as string;
      sent.push({ name, input: command.input });
      if (name === "HeadObjectCommand") return { ContentLength: 5 };
      if (name === "ListObjectVersionsCommand") {
        return command.input.KeyMarker
          ? { IsTruncated: false, DeleteMarkers: [{ Key: key, VersionId: "m1" }] }
          : { IsTruncated: true, NextKeyMarker: key, NextVersionIdMarker: "v1", Versions: [{ Key: key, VersionId: "v2" }, { Key: `${key}x`, VersionId: "other" }, { Key: key, VersionId: "v1" }] };
      }
      return {};
    });
    const store = s3Store({ bucket: "rooftec-photos-test", client });
    expect(await store.delete(key)).toBe(true);
    const lists = sent.filter((c) => c.name === "ListObjectVersionsCommand");
    expect(lists.map((c) => c.input.Prefix)).toEqual([key, key]);
    const deleted = sent.filter((c) => c.name === "DeleteObjectsCommand").flatMap((c) => c.input.Delete.Objects);
    expect(deleted).toEqual([{ Key: key, VersionId: "v2" }, { Key: key, VersionId: "v1" }, { Key: key, VersionId: "m1" }]);
  });

  it("answers false for a key that was not there, and throws when the bucket refuses a version", async () => {
    const missing = Object.assign(new Error("nf"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
    const none = s3Store({ bucket: "b", client: fakeClient((c: any) => { if (c.constructor.name === "HeadObjectCommand") throw missing; return { IsTruncated: false }; }) });
    expect(await none.delete(key)).toBe(false);
    const denied = s3Store({
      bucket: "b",
      client: fakeClient((c: any) => {
        const n = c.constructor.name;
        if (n === "HeadObjectCommand") return { ContentLength: 5 };
        if (n === "ListObjectVersionsCommand") return { Versions: [{ Key: key, VersionId: "v1" }] };
        return { Errors: [{ Code: "AccessDenied" }] };
      }),
    });
    await expect(denied.delete(key)).rejects.toThrow(/AccessDenied/);
  });
});
