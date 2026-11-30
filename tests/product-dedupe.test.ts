import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("resubmission soft-delists earlier versions of the same seller/title", () => {
  const helper = read("src/lib/product-dedupe.ts");
  const submit = read("src/app/api/seller/products/[id]/submit/route.ts");

  assert.match(helper, /normalizeProductTitle\(title: string\)/);
  assert.match(helper, /trim\(\)\.toLowerCase\(\)\.replace\(\/\\s\+\/g, " "\)/);
  assert.match(helper, /\.in\("status", SUPERSEDED_STATUSES\)/);
  assert.match(helper, /status: "removed"/);
  assert.match(helper, /approved_at: null/);
  assert.match(helper, /approved_by: null/);
  assert.match(helper, /action: "product\.superseded"/);
  assert.doesNotMatch(helper, /\.delete\(\)/);

  assert.match(submit, /supersedeDuplicateProducts\(user, seller\.id, id,/);
  assert.match(submit, /supersededIds/);
});

test("approval clears any remaining duplicate approvals", () => {
  const source = read("src/lib/admin-products.ts");

  assert.match(source, /supersedeDuplicateProducts\(admin, product\.seller_id, productId,/);
  assert.match(source, /if \(status === "approved" && product\.seller_id\)/);
});
