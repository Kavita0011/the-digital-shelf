import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("admins can soft-remove products from the moderation table", () => {
  const page = read("src/app/admin/products/page.tsx");
  const route = read("src/app/api/admin/products/[id]/remove/route.ts");

  assert.match(page, /label="Remove"/);
  assert.match(page, /\/api\/admin\/products\/\$\{id\}\/remove/);
  assert.match(page, /\["pending_review", "approved", "hidden", "rejected"\]/);

  assert.match(route, /requireRole\("admin"\)/);
  assert.match(route, /transitionProduct\(req, admin, id, "removed"/);
  assert.doesNotMatch(route, /\.delete\(\)/);
});

test("moderation cannot remove or hide a product while its file is scanning", () => {
  const transition = read("src/lib/admin-products.ts");

  assert.match(transition, /\["hidden", "removed"\]\.includes\(status\)/);
  assert.match(transition, /\["uploading", "scanning"\]\.includes\(product\.status\)/);
  assert.match(transition, /invalid_transition/);
  assert.match(transition, /action: `product\.\$\{status\}`/);
});
