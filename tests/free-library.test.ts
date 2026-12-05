import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

test("the free library lists approved zero-price products and is discoverable", () => {
  const page = read("src/app/free/page.tsx");
  const layout = read("src/app/layout.tsx");
  const mobile = read("src/components/mobile-nav.tsx");
  const home = read("src/app/page.tsx");

  assert.match(page, /\.eq\("status", "approved"\)/);
  assert.match(page, /\.eq\("price", 0\)/);
  assert.match(page, /No payment required/);
  assert.match(page, /ProductCard/);
  assert.ok(layout.includes('{ href: "/free", label: "Free" }'));
  assert.ok(mobile.includes('{ href: "/free", label: "Free library" }'));
  assert.match(home, /href="\/free"/);
});
