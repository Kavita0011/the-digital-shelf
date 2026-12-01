import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("download links are app-relative and gated through the API", () => {
  const source = read("src/lib/downloads.ts");
  assert.match(source, /const url = `\/api\/downloads\/\$\{token\}`/);
  assert.doesNotMatch(source, /NEXT_PUBLIC_APP_URL\}\/api\/downloads/);
});

test("buyer download link navigates to the issued URL", () => {
  const source = read("src/components/download-link.tsx");
  assert.match(source, /apiFetch<\{ url: string \}>\(`\/api\/buyer\/downloads\/\$\{orderId\}`\)/);
  assert.match(source, /window\.location\.href = data\.url/);
});
