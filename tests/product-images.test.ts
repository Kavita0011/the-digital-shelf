import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { validatePreviewImage } from "../src/lib/product-images";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWPgEpHjEpFjQKEADmEBaYM7MrcAAAAASUVORK5CYII=", "base64");
const JPEG = Buffer.from("/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAFAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJAB58//2Q==", "base64");

test("valid PNG and JPG previews are accepted with real dimensions", () => {
  const png = validatePreviewImage(PNG, "cover.png");
  assert.deepEqual({ mime: png.mime, ext: png.ext, width: png.width, height: png.height }, {
    mime: "image/png", ext: "png", width: 2, height: 3,
  });
  const jpg = validatePreviewImage(JPEG, "cover.JPEG");
  assert.deepEqual({ mime: jpg.mime, ext: jpg.ext, width: jpg.width, height: jpg.height }, {
    mime: "image/jpeg", ext: "jpg", width: 4, height: 5,
  });
});

test("preview validation rejects other formats, wrong extensions and traversal names", () => {
  assert.throws(() => validatePreviewImage(Buffer.from("GIF89a"), "cover.gif"), { status: 400 });
  assert.throws(() => validatePreviewImage(PNG, "cover.svg"), { status: 400 });
  assert.throws(() => validatePreviewImage(PNG, "../cover.png"), { status: 400 });
  assert.throws(() => validatePreviewImage(Buffer.concat([PNG, Buffer.from("extra")]), "cover.png"), { status: 400 });
  assert.throws(() => validatePreviewImage(PNG.subarray(0, PNG.length - 12), "cover.png"), { status: 400 });
  assert.throws(() => validatePreviewImage(Buffer.concat([JPEG, Buffer.from("extra")]), "cover.jpg"), { status: 400 });
  assert.throws(() => validatePreviewImage(JPEG.subarray(0, JPEG.length - 2), "cover.jpg"), { status: 400 });
});

test("preview validation rejects a polyglot and an oversized image", () => {
  const polyglot = Buffer.concat([PNG.subarray(0, 24), JPEG.subarray(8)]);
  assert.throws(() => validatePreviewImage(polyglot, "cover.png"), { status: 400 });
  const oversized = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024, 0)]);
  assert.throws(() => validatePreviewImage(oversized, "cover.png"), { status: 400 });
});

test("preview upload route is seller-scoped and never takes a client-supplied URL", () => {
  const source = read("src/app/api/seller/images/route.ts");
  assert.match(source, /requireUser\(\)/);
  assert.match(source, /user\.role !== "seller"/);
  assert.match(source, /verification_status !== "approved"/);
  assert.match(source, /req\.formData\(\)/);
  assert.match(source, /uploadPreviewImage\(String\(seller\.id\)/);
  assert.doesNotMatch(source, /previewImageUrl/);
  assert.match(source, /rateLimit\(/);
});

test("client helper preserves the multipart boundary for FormData", () => {
  const source = read("src/lib/client-api.ts");
  assert.match(source, /init\.body instanceof FormData/);
  assert.match(source, /if \(!\(init\.body instanceof FormData\)\) headers\.set\("content-type", "application\/json"\)/);
});

test("product form uploads images instead of accepting arbitrary URLs", () => {
  const source = read("src/components/upload-wizard.tsx");
  assert.match(source, /\/api\/seller\/images/);
  assert.match(source, /accept="\.jpg,\.jpeg,\.png,image\/jpeg,image\/png"/);
  assert.match(source, /<input type="hidden" name="previewImageUrl"/);
  assert.doesNotMatch(source, /name="previewImageUrl" type="url"/);
});
