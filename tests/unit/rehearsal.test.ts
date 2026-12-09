// A53b: the rehearsal override and Caddyfile stay the server's files plus only what a desktop needs.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (f: string) => readFileSync(join(process.cwd(), "deploy", f), "utf8");
type Svc = { image?: string; build?: unknown; mem_limit?: string; volumes?: string[]; ports?: unknown };
type Compose = { services: Record<string, Svc>; volumes?: Record<string, unknown> };
const base = parse(read("docker-compose.yml")) as Compose;
const over = parse(read("docker-compose.rehearsal.yml")) as Compose;

describe("rehearsal compose override", () => {
  it("names no image or build on any service, so it inherits the base's images", () => {
    for (const svc of Object.values(over.services)) {
      expect(svc).not.toHaveProperty("image");
      expect(svc).not.toHaveProperty("build");
    }
  });
  it("limits app memory to 2g", () => {
    expect(over.services.app?.mem_limit).toBe("2g");
  });
  it("has no PHOTO_BUCKET", () => {
    expect(JSON.stringify(over)).not.toContain("PHOTO_BUCKET");
  });
  it("keeps photos in a named volume at /app/data/blobs", () => {
    const line = over.services.app?.volumes?.find((v) => v.endsWith(":/app/data/blobs"));
    expect(line).toBeDefined();
    const source = line!.split(":")[0]!;
    expect(source).toMatch(/^[A-Za-z0-9_]+$/);
    expect(over.volumes).toHaveProperty(source);
  });
  it("declares no ports", () => {
    for (const svc of Object.values(over.services)) expect(svc.ports).toBeUndefined();
  });
  it("mounts the rehearsal Caddyfile where the base mounts its own", () => {
    expect(over.services.caddy?.volumes).toEqual(["./Caddyfile.rehearsal:/etc/caddy/Caddyfile:ro"]);
    expect(base.services.caddy?.volumes).toContain("./Caddyfile:/etc/caddy/Caddyfile:ro");
  });
});

describe("rehearsal Caddyfile", () => {
  const lines = (t: string) => t.split("\n").filter((l) => !l.trim().startsWith("#"));
  it("is the production Caddyfile except the site line, tls internal and default_sni", () => {
    const prod = lines(read("Caddyfile"));
    const reh = lines(read("Caddyfile.rehearsal"));
    expect(reh).toContain("{$SITE_ADDRESS} {");
    expect(reh.filter((l) => l.trim() === "tls internal")).toHaveLength(1);
    expect(reh.filter((l) => l.trim() === "default_sni {$SITE_ADDRESS}")).toHaveLength(1);
    const strip = (ls: string[]) =>
      ls.filter((l) => !/^\{\$SITE_ADDRESS.*\{$/.test(l) && l.trim() !== "tls internal" && l.trim() !== "default_sni {$SITE_ADDRESS}");
    expect(strip(reh)).toEqual(strip(prod));
    expect(strip(prod)).toHaveLength(prod.length - 1);
  });
  it("masks the customer link token in both loggers", () => {
    const masks = read("Caddyfile.rehearsal").split("\n").filter((l) => l.trim() === "request>headers>X-Rooftec-Link replace REDACTED");
    expect(masks).toHaveLength(2);
  });
});
