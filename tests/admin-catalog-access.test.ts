import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("admins can create products with a real approved seller profile", () => {
  const helper = read("src/lib/seller-access.ts");

  assert.match(helper, /user\.role === "seller" \|\| isAdmin\(user\.role\)/);
  assert.match(helper, /if \(user\.impersonating\) return false/);
  assert.match(helper, /isAdmin\(user\.realRole\)/);
  assert.match(helper, /store_name: "The Digital Shelf Admin"/);
  assert.match(helper, /verification_status: "approved"/);
  assert.match(helper, /verification_status !== "approved"/);
});

test("every catalog action resolves ownership through the shared access helper", () => {
  const routes = [
    "src/app/api/seller/products/route.ts",
    "src/app/api/seller/products/[id]/route.ts",
    "src/app/api/seller/products/[id]/submit/route.ts",
    "src/app/api/uploads/presign/route.ts",
    "src/app/api/uploads/complete/route.ts",
    "src/app/api/seller/images/route.ts",
  ];
  for (const route of routes) {
    assert.match(read(route), /sellerProfileFor\(user\)/, `${route} must use sellerProfileFor`);
  }
});

test("admin navigation and product table expose product creation", () => {
  assert.match(read("src/components/dashboard-nav.tsx"), /\["\/seller\/upload", "Create product"\]/);
  assert.match(read("src/app/admin/products/page.tsx"), /href="\/seller\/upload"/);
});
