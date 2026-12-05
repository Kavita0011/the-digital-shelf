import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { downloadFilename } from "../src/lib/storage";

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

test("signed downloads preserve the product file extension", () => {
  assert.equal(downloadFilename("sellers/seller-id/products/file-id.pdf"), "file-id.pdf");
  assert.equal(downloadFilename("sellers/seller-id/products/guide.epub"), "guide.epub");
  assert.equal(downloadFilename("file-id.pdf"), "file-id.pdf");
  const source = read("src/lib/storage.ts");
  assert.match(source, /download: downloadFilename\(path\)/);
  assert.doesNotMatch(source, /download: "download"/);
});
