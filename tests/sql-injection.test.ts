import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { buildIlikeFilter, sanitizeSearchTerm } from "../src/lib/search";
import { enumParam, parseSlugParam, parseTokenParam, parseUuidParam, patternParam } from "../src/lib/query";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const UUID = "81871e7b-f90b-4eed-8261-f8f809915798";
const TOKEN = "a".repeat(64);

/** Payloads that attempt SQL, PostgREST filter and URL parameter injection. */
const PAYLOADS = [
  "' OR 1=1 --",
  `${UUID}' or id.gt.0 --`,
  "admin'/*",
  "1); DROP TABLE products;--",
  "%27%20OR%201%3D1",
  "widget,or(id.gt.0)",
  "title.eq.private,or(id.gt.0)",
  "a\\b(c)%d)e,f",
  "\u0000admin\u000a",
  "<script>alert(1)</script>",
];

test("parameter validators reject SQL and PostgREST injection payloads", () => {
  for (const payload of PAYLOADS) {
    assert.throws(() => parseUuidParam(payload), { status: 400 }, `uuid accepted ${payload}`);
    assert.throws(() => parseSlugParam(payload), { status: 400 }, `slug accepted ${payload}`);
    assert.throws(() => parseTokenParam(payload), { status: 400 }, `token accepted ${payload}`);
    assert.throws(() => patternParam(payload, "filter"), { status: 400 }, `pattern accepted ${payload}`);
    assert.throws(() => enumParam(payload, ["approved", "rejected"] as const, "status"), { status: 400 }, `enum accepted ${payload}`);
  }
  assert.equal(parseUuidParam(UUID), UUID);
  assert.equal(parseTokenParam(TOKEN), TOKEN);
  assert.equal(parseSlugParam("the-pcos-reset"), "the-pcos-reset");
});

test("search filter never emits group syntax or extra conditions", () => {
  for (const payload of PAYLOADS) {
    const filter = buildIlikeFilter(payload, "title", "short_description");
    assert.ok(!filter.includes(",or("), filter);
    assert.ok(!filter.includes("("), filter);
    assert.ok(!filter.includes(")"), filter);
    assert.equal(filter.split(",").length, 2, filter);
    assert.ok(!/[^\p{L}\p{N}\s._,%]/u.test(filter), filter);
    assert.ok(!/[='\\()%,]/u.test(sanitizeSearchTerm(payload)), payload);
  }
});

function apiSources(): Array<{ path: string; source: string }> {
  const dir = join(root, "src/app/api");
  const out: Array<{ path: string; source: string }> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const routeFile = join(dir, entry.name, "route.ts");
    try {
      out.push({ path: routeFile, source: readFileSync(routeFile, "utf8") });
    } catch {
      // Nested routes are checked below via their own route.ts files.
    }
  }
  for (const segment of ["admin/products", "admin/users", "seller/products", "uploads"]) {
    const nested = join(dir, segment);
    try {
      for (const entry of readdirSync(nested, { withFileTypes: true })) {
        const routeFile = join(nested, entry.name, "route.ts");
        try { out.push({ path: routeFile, source: readFileSync(routeFile, "utf8") }); } catch {}
      }
    } catch {}
  }
  return out;
}

test("no API route interpolates user input into a PostgREST filter or RPC", () => {
  for (const { path, source } of apiSources()) {
    assert.doesNotMatch(source, /\.or\([`"'][^`"']*\$\{/, `${path} builds .or() with a template literal`);
    assert.doesNotMatch(source, /\.ilike\([`"'][^`"']*\$\{/, `${path} builds .ilike() with a template literal`);
    assert.doesNotMatch(source, /\.eq\([`"'][^`"']*\$\{/, `${path} builds .eq() with a template literal`);
    assert.doesNotMatch(source, /\.rpc\([`"'][^`"']*\$\{/, `${path} builds .rpc() with a template literal`);
  }
});

test("dynamic read endpoints use allowlists and bound parameters", () => {
  const search = read("src/app/api/products/search/route.ts");
  assert.match(search, /buildIlikeFilter\(q, "title", "short_description"\)/);
  assert.doesNotMatch(search, /\.or\(`/);

  const audit = read("src/app/api/admin/audit-logs/route.ts");
  assert.match(audit, /patternParam\(/);
  assert.match(audit, /\.eq\("action", action\)/);

  const detail = read("src/app/products/[slug]/page.tsx");
  assert.match(detail, /safeSlug\(\(await params\)\.slug\)/);
  assert.match(detail, /parseSlugParam\(value\)/);
  assert.match(detail, /\.eq\("slug", slug\)/);

  const publicCatalog = read("src/lib/public-catalog.ts").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(publicCatalog, /PUBLIC_PRODUCT_COLUMNS/);
  assert.doesNotMatch(publicCatalog, /select\(\s*["'`]\*/);
});
