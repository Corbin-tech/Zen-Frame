import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createStaticServer, SECURITY_HEADERS } from "../server.mjs";

const SECRET = "top-secret-outside-dist";
let parentDir: string;
let distDir: string;
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  // distDir sits inside a parent that also holds secret.txt, so a traversal
  // past the containment guard would expose a real file.
  parentDir = mkdtempSync(path.join(tmpdir(), "zen-frame-root-"));
  writeFileSync(path.join(parentDir, "secret.txt"), SECRET);
  distDir = path.join(parentDir, "dist");
  mkdirSync(distDir);
  mkdirSync(path.join(distDir, "_astro"), { recursive: true });

  writeFileSync(path.join(distDir, "index.html"), "<h1>Home</h1>");
  writeFileSync(path.join(distDir, "privacy.html"), "<h1>Privacy</h1>");
  writeFileSync(path.join(distDir, "404.html"), "<h1>Not Found</h1>");
  writeFileSync(path.join(distDir, "site.webmanifest"), '{"name":"Zen Frame"}');
  writeFileSync(path.join(distDir, "sw.js"), "self.addEventListener('fetch', () => {});");
  writeFileSync(path.join(distDir, "_astro", "app.123.js"), "console.log('ok');");

  server = createStaticServer({ distDir });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  rmSync(parentDir, { recursive: true, force: true });
});

describe("static deployment server", () => {
  test("serves root and clean URLs with security headers", async () => {
    const rootRes = await fetch(`${baseUrl}/`);
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(rootRes.headers.get("cache-control")).toBe("no-cache");
    expect(await rootRes.text()).toBe("<h1>Home</h1>");

    for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
      expect(rootRes.headers.get(header.toLowerCase())).toBe(value);
    }

    const privacyRes = await fetch(`${baseUrl}/privacy?utm=test`);
    expect(privacyRes.status).toBe(200);
    expect(await privacyRes.text()).toBe("<h1>Privacy</h1>");

    const trailingSlashRes = await fetch(`${baseUrl}/privacy/`);
    expect(trailingSlashRes.status).toBe(200);
    expect(await trailingSlashRes.text()).toBe("<h1>Privacy</h1>");
  });

  test("serves static assets with proper MIME types and cache policies", async () => {
    const assetRes = await fetch(`${baseUrl}/_astro/app.123.js`);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get("content-type")).toBe("application/javascript; charset=utf-8");
    expect(assetRes.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");

    const manifestRes = await fetch(`${baseUrl}/site.webmanifest`);
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");

    const swRes = await fetch(`${baseUrl}/sw.js`);
    expect(swRes.status).toBe(200);
    expect(swRes.headers.get("cache-control")).toBe("no-cache");
  });

  test("serves 404.html with 404 status for missing routes and blocks traversal", async () => {
    const missingRes = await fetch(`${baseUrl}/does-not-exist`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("cache-control")).toBe("no-cache");
    expect(await missingRes.text()).toBe("<h1>Not Found</h1>");

    // An encoded separator survives URL normalization, so the decoded path
    // "/../secret.txt" reaches the server's containment guard.
    const traversalRes = await fetch(`${baseUrl}/..%2fsecret.txt`);
    expect(traversalRes.status).toBe(404);
    expect(await traversalRes.text()).not.toContain(SECRET);
  });

  test("handles HEAD, non-GET methods, and malformed URLs", async () => {
    const headRes = await fetch(`${baseUrl}/`, { method: "HEAD" });
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe("");

    const postRes = await fetch(`${baseUrl}/`, { method: "POST" });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get("allow")).toBe("GET, HEAD");

    const badUrlRes = await fetch(`${baseUrl}/%E0%A4%A`);
    expect(badUrlRes.status).toBe(400);
  });
});
