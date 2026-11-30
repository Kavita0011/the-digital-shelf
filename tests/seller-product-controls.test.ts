import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("seller delete is role- and owner-scoped and soft-deletes", () => {
  const source = read("src/app/api/seller/products/[id]/route.ts");

  assert.match(source, /export const DELETE = route/);
  assert.match(source, /user\.role !== "seller"/);
  assert.match(source, /assertOwnership\(user\.id, id\)/);
  assert.match(source, /status: "removed"/);
  assert.match(source, /action: "product\.deleted"/);
  assert.match(source, /softDelete: true/);
  // Hard deletes would break order, payment and invoice history.
  assert.doesNotMatch(source, /\.delete\(\)/);
});

test("sellers can edit every product except one actively scanning", async () => {
  const { canSellerEdit } = await import("../src/lib/product-workflow");

  for (const status of ["draft", "rejected", "pending_review", "approved", "hidden", "removed"]) {
    assert.equal(canSellerEdit(status), true, `${status} should be editable`);
  }
  for (const status of ["uploading", "scanning"]) {
    assert.equal(canSellerEdit(status), false, `${status} should not be editable`);
  }
});

test("new uploads are idempotent and cannot duplicate a seller's existing title", () => {
  const create = read("src/app/api/seller/products/route.ts");
  const wizard = read("src/components/upload-wizard.tsx");
  const client = read("src/lib/client-api.ts");

  assert.match(create, /req\.headers\.get\("x-idempotency-key"\)/);
  assert.match(create, /parseUuidParam\(keyHeader, "upload key"\)/);
  assert.match(create, /product\.draft_reused/);
  assert.match(create, /normalizeTitle\(body\.title\)/);
  assert.match(create, /closedKey \? "draft_closed" : "duplicate_title"/);
  assert.match(create, /error\?\.code === "23505"/);
  assert.doesNotMatch(create, /\.insert\(\{[\s\S]*randomUUID\(\)/);

  assert.match(wizard, /DRAFT_STORAGE_KEY = "digital-shelf:product-draft"/);
  assert.match(wizard, /savingRef\.current/);
  assert.match(wizard, /headers: \{ "x-idempotency-key": key \}/);
  assert.match(wizard, /writeStoredDraft\(\{ productId: product\.id, draftKey: key \}\)/);
  assert.match(wizard, /clearStoredDraft\(\)/);
  assert.match(wizard, /if \(isEdit\) return;/);
  assert.match(wizard, /const key = isEdit \? "" : draftKey \|\| newDraftKey\(\)/);
  assert.match(client, /code\?: string/);
});

test("editing patches the same product and refuses a title twin", () => {
  const edit = read("src/app/api/seller/products/[id]/route.ts");
  const wizard = read("src/components/upload-wizard.tsx");

  assert.ok(wizard.includes('method: "PATCH"'));
  assert.ok(wizard.includes("/api/seller/products/${initialProduct!.id}"));
  assert.doesNotMatch(edit, /\.insert\(/);
  assert.match(edit, /normalizeTitle\(body\.title\)/);
  assert.match(edit, /\.neq\("id", id\)/);
  assert.match(edit, /duplicate_title/);
  assert.match(edit, /file_id: null/);
});

test("refund policy survives repeated create and edit saves", () => {
  const create = read("src/app/api/seller/products/route.ts");
  const edit = read("src/app/api/seller/products/[id]/route.ts");
  const editPage = read("src/app/seller/products/[id]/edit/page.tsx");

  assert.match(create, /refund_policy: body\.refundPolicy/);
  assert.doesNotMatch(create, /rejection_reason: `Refund\/support policy:/);

  assert.match(edit, /refund_policy: body\.refundPolicy/);
  assert.match(edit, /rejection_reason: null/);
  assert.doesNotMatch(edit, /rejection_reason: `Refund\/support policy:/);

  assert.match(editPage, /preview_image_url,refund_policy,copyright_confirmed,safety_policy_confirmed,rejection_reason,status/);
  assert.match(editPage, /String\(product\.refund_policy \?\? ""\)\.trim\(\)/);
  assert.match(editPage, /REFUND_PREFIX/);
});

test("create and edit store the seller's actual copyright and safety confirmations", () => {
  const wizard = read("src/components/upload-wizard.tsx");
  const create = read("src/app/api/seller/products/route.ts");
  const edit = read("src/app/api/seller/products/[id]/route.ts");
  const editPage = read("src/app/seller/products/[id]/edit/page.tsx");

  assert.match(wizard, /function checked\(fd: FormData, name: string\)/);
  assert.match(wizard, /copyrightConfirmed: checked\(fd, "copyrightConfirmed"\)/);
  assert.match(wizard, /safetyPolicyConfirmed: checked\(fd, "safetyPolicyConfirmed"\)/);
  assert.match(wizard, /name="copyrightConfirmed" required/);
  assert.match(wizard, /name="safetyPolicyConfirmed" required/);
  assert.match(wizard, /<fieldset/);

  assert.match(create, /copyright_confirmed: body\.copyrightConfirmed/);
  assert.match(create, /safety_policy_confirmed: body\.safetyPolicyConfirmed/);
  assert.match(edit, /copyright_confirmed: body\.copyrightConfirmed/);
  assert.match(edit, /safety_policy_confirmed: body\.safetyPolicyConfirmed/);

  assert.match(editPage, /copyright_confirmed,safety_policy_confirmed/);
  assert.match(editPage, /copyrightConfirmed: Boolean\(product\.copyright_confirmed\)/);
  assert.match(editPage, /safetyPolicyConfirmed: Boolean\(product\.safety_policy_confirmed\)/);
});

test("seller dashboard exposes edit and delete controls", () => {
  const page = read("src/app/seller/products/page.tsx");
  const actions = read("src/components/seller-product-actions.tsx");
  const editPage = read("src/app/seller/products/[id]/edit/page.tsx");

  assert.match(page, /<SellerProductActions/);
  assert.match(actions, /window\.confirm/);
  assert.match(actions, /method: "DELETE"/);
  assert.match(actions, /canSellerEdit\(status\)/);
  assert.match(editPage, /canSellerEdit\(product\.status\)/);
  assert.match(editPage, /it never creates a copy/);
});
