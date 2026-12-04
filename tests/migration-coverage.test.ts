import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const EXPECTED_MIGRATIONS = [
  "0001_init.sql",
  "0002_functions.sql",
  "0003_security_fixes.sql",
  "0004_public_column_privileges.sql",
  "0005_webhook_idempotency.sql",
  "0006_cloudflare_scan_queue.sql",
  "0007_notifications.sql",
  "0008_account_controls.sql",
  "0009_product_taxonomy.sql",
  "0010_workflow_fixes.sql",
  "0011_session_limits.sql",
  "0012_notification_coverage.sql",
  "0013_important_notifications.sql",
  "0014_product_draft_idempotency.sql",
  "0015_product_refund_policy.sql",
  "0016_product_confirmations.sql",
  "0017_better_categories.sql",
];

const combinedPath = join(process.cwd(), "supabase", "ALL_MIGRATIONS_COMBINED.sql");
const migrationsDir = join(process.cwd(), "supabase", "migrations");

test("all migrations 0001-0017 exist and are combined in numeric order", () => {
  const combined = readFileSync(combinedPath, "utf8");
  let previousIndex = -1;

  for (const name of EXPECTED_MIGRATIONS) {
    assert.ok(existsSync(join(migrationsDir, name)), `${name} is missing from supabase/migrations`);
    const index = combined.indexOf(name);
    assert.ok(index >= 0, `${name} is missing from ALL_MIGRATIONS_COMBINED.sql`);
    assert.ok(index > previousIndex, `${name} appears out of numeric order`);
    previousIndex = index;
  }
});

test("combined migration file includes the new workflow RPC and credit spend type", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0010_workflow_fixes.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0010 must be appended verbatim");
  assert.match(combined, /function public\.increment_view_count\(p_product_id uuid\)/);
  assert.match(combined, /'promotional_bonus', 'referral_bonus', 'reversal', 'expiry'/);
  assert.match(combined, /transaction_type in \('purchase', 'spend'\)/);
});

test("combined migration file includes the session-limit RPCs", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0011_session_limits.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0011 must be appended verbatim");
  assert.match(combined, /function public\.enforce_user_session_limit/);
  assert.match(combined, /revoke_user_session\(uuid, uuid\) to service_role/);
});

test("combined migration file includes payment, refund, dispute and admin notification triggers", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0012_notification_coverage.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0012 must be appended verbatim");
  for (const trigger of [
    "payment_notification",
    "refund_notification",
    "dispute_notification",
    "admin_activity_notification",
  ]) {
    assert.match(combined, new RegExp(`create trigger ${trigger}`));
  }
  assert.match(combined, /not exists \(select 1 from public\.users where id = p_user_id\)/);
});

test("combined migration file trims notifications to important events and adds archive support", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0013_important_notifications.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0013 must be appended verbatim");

  assert.match(combined, /add column if not exists archived_at timestamptz/);
  assert.match(combined, /drop trigger if exists seller_created_notification on public\.seller_profiles/);
  assert.match(combined, /NEW\.transaction_type in \('spend', 'expiry'\)/);
  assert.match(combined, /NEW\.status not in \('failed', 'partially_refunded', 'disputed'\)/);
  assert.match(combined, /Admin security alert/);
  assert.match(combined, /'admin\.impersonate_start', 'admin\.impersonate_stop'/);
  assert.match(combined, /'credits\.grant', 'credits\.deduct', 'credits\.freeze', 'credits\.reverse'/);
  assert.doesNotMatch(migration, /perform public\.notify_user\(\s*NEW\.reporter_id,\s*'report',\s*'Report submitted'/);
});

test("combined migration file makes upload drafts idempotent", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0014_product_draft_idempotency.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0014 must be appended verbatim");

  assert.match(combined, /add column if not exists draft_key uuid/);
  assert.match(combined, /create unique index if not exists products_seller_draft_key_uidx/);
  assert.match(combined, /on public\.products \(seller_id, draft_key\)/);
  assert.match(combined, /where draft_key is not null/);
});

test("combined migration file persists refund policy separately from rejection reason", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0015_product_refund_policy.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0015 must be appended verbatim");

  assert.match(combined, /add column if not exists refund_policy text/);
  assert.match(combined, /comment on column public\.products\.refund_policy/);
  assert.match(combined, /rejection_reason like 'Refund\/support policy: %'/);
  assert.match(combined, /substring\(rejection_reason from length\('Refund\/support policy: '\) \+ 1\)/);
});

test("combined migration file records seller copyright and safety confirmations", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0016_product_confirmations.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0016 must be appended verbatim");

  assert.match(combined, /copyright_confirmed boolean not null default false/);
  assert.match(combined, /safety_policy_confirmed boolean not null default false/);
  assert.match(combined, /comment on column public\.products\.copyright_confirmed/);
  assert.match(combined, /comment on column public\.products\.safety_policy_confirmed/);
});

test("combined migration file refreshes the buyer-facing category taxonomy", () => {
  const combined = readFileSync(combinedPath, "utf8");
  const migration = readFileSync(join(migrationsDir, "0017_better_categories.sql"), "utf8");
  assert.ok(combined.includes(migration.trim()), "0017 must be appended verbatim");

  for (const slug of ["notes-study-guides", "templates-productivity", "ebooks-guides", "journals-trackers", "resumes-portfolios"]) {
    assert.ok(migration.includes(`'${slug}'`), `0017 must include ${slug}`);
  }
  assert.match(migration, /on conflict \(slug\) do update/);
  assert.match(migration, /delete from public\.categories c/);
  assert.match(migration, /not exists \(\s*select 1 from public\.products p where p\.category_id = c\.id\s*\)/);
});
