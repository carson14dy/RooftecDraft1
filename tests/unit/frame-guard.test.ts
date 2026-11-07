import type { AddressInfo } from "node:net";

import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { frameGuard, withFrameAncestorsNone } from "../../server/frame-guard";

// T13 anti-framing (Carson's teardown notes, 2026-11-07: "another website could embed the signing page and trick a
// customer into clicking 'Sign'. Both competitors block that"): every response of the app, HTML and API alike, carries
// Content-Security-Policy frame-ancestors 'none' and X-Frame-Options DENY. A response that sets its own policy keeps
// its other directives; its frame-ancestors becomes 'none'.

describe("withFrameAncestorsNone", () => {
  it("adds frame-ancestors 'none' to a policy, keeps every other directive, and replaces any other frame-ancestors", () => {
    expect(withFrameAncestorsNone(undefined)).toBe("frame-ancestors 'none'");
    expect(withFrameAncestorsNone("")).toBe("frame-ancestors 'none'");
    expect(withFrameAncestorsNone("default-src 'self'")).toBe("default-src 'self'; frame-ancestors 'none'");
    expect(withFrameAncestorsNone("default-src 'self'; Frame-Ancestors https://example.test;  img-src data: ;")).toBe("default-src 'self'; img-src data:; frame-ancestors 'none'");
    expect(withFrameAncestorsNone("frame-ancestors 'none'")).toBe("frame-ancestors 'none'");
  });
});

describe("frameGuard", () => {
  let base = "";
  let close: () => Promise<void>;
  beforeAll(async () => {
    const app = express();
    app.use(frameGuard);
    app.use(frameGuard); // mounted twice (server/index.js and server/app.ts): applied once
    app.get("/plain", (_req, res) => {
      res.json({ ok: true });
    });
    app.get("/own", (_req, res) => {
      res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'self'");
      res.setHeader("X-Frame-Options", "SAMEORIGIN");
      res.send("own");
    });
    app.get("/append", (_req, res) => {
      res.append("Content-Security-Policy", "img-src 'self'");
      res.removeHeader("X-Frame-Options");
      res.end("appended");
    });
    app.get("/write-head", (_req, res) => {
      res.writeHead(201, { "Content-Security-Policy": "script-src 'self'", "X-Frame-Options": "SAMEORIGIN" });
      res.end();
    });
    app.get("/write-head-list", (_req, res) => {
      res.writeHead(202, "Fine", ["Content-Security-Policy", "base-uri 'none'", "X-Test", "1"]);
      res.end();
    });
    app.get("/boom", () => {
      throw new Error("synthetic failure");
    });
    const listener = app.listen(0);
    await new Promise<void>((resolve) => listener.once("listening", () => resolve()));
    base = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
    close = () => new Promise<void>((resolve) => listener.close(() => resolve()));
  });
  afterAll(async () => close?.());

  const get = async (path: string) => {
    const res = await fetch(`${base}${path}`, { redirect: "manual" });
    await res.arrayBuffer();
    return { status: res.status, csp: res.headers.get("content-security-policy"), xfo: res.headers.get("x-frame-options"), test: res.headers.get("x-test") };
  };

  it("sets both headers on a plain answer, once", async () => {
    expect(await get("/plain")).toMatchObject({ status: 200, csp: "frame-ancestors 'none'", xfo: "DENY" });
  });

  it("merges a route's own policy and overrides its framing choices", async () => {
    expect(await get("/own")).toMatchObject({ status: 200, csp: "default-src 'self'; frame-ancestors 'none'", xfo: "DENY" });
    expect(await get("/append")).toMatchObject({ status: 200, csp: "img-src 'self'; frame-ancestors 'none'", xfo: "DENY" });
  });

  it("covers headers handed to writeHead itself, as an object or a flat list", async () => {
    expect(await get("/write-head")).toMatchObject({ status: 201, csp: "script-src 'self'; frame-ancestors 'none'", xfo: "DENY" });
    expect(await get("/write-head-list")).toMatchObject({ status: 202, csp: "base-uri 'none'; frame-ancestors 'none'", xfo: "DENY", test: "1" });
  });

  it("covers Express's own 404 and error answers, keeping their default-src 'none'", async () => {
    expect(await get("/nowhere")).toMatchObject({ status: 404, csp: "default-src 'none'; frame-ancestors 'none'", xfo: "DENY" });
    expect(await get("/boom")).toMatchObject({ status: 500, csp: "default-src 'none'; frame-ancestors 'none'", xfo: "DENY" });
  });
});
