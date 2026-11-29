import { randomUUID } from "node:crypto";
import { HttpError } from "./auth";
import { getSupabaseAdmin } from "./admin-db";
import { getServerEnv } from "./env";
import { assertSafeFilename, detectMime } from "./file-security";

/**
 * Buyer-facing preview images. Unlike product files, these live in a public
 * Storage bucket because product cards and detail pages render them directly.
 * Only JPG and PNG are accepted, and the bytes are structurally validated
 * before they are allowed into the bucket.
 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 8192;

interface ValidatedImage {
  mime: "image/jpeg" | "image/png";
  ext: "jpg" | "png";
  width: number;
  height: number;
}

function imageBucket(): string {
  return process.env.SUPABASE_IMAGES_BUCKET || "product-images";
}

function invalid(message: string): never {
  throw new HttpError(400, message, "invalid_image");
}

function dimension(value: number): void {
  if (!Number.isInteger(value) || value < 1 || value > MAX_DIMENSION) invalid("Preview image dimensions are invalid");
}

/** Parse PNG IHDR + IEND so a truncated or appended file cannot pass. */
function validatePng(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 33) invalid("Preview image is too short");
  if (buffer.subarray(12, 16).toString("ascii") !== "IHDR") invalid("Invalid PNG header");
  if (buffer.readUInt32BE(8) !== 13) invalid("Invalid PNG IHDR length");
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  dimension(width);
  dimension(height);
  const tail = buffer.subarray(-12);
  if (tail.readUInt32BE(0) !== 0 || tail.subarray(4, 8).toString("ascii") !== "IEND") {
    invalid("PNG is incomplete or has trailing data");
  }
  return { width, height };
}

/** Walk JPEG markers to the first SOF segment; require a proper EOI. */
function validateJpeg(buffer: Buffer): { width: number; height: number } {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) invalid("Invalid JPEG header");
  if (buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) invalid("JPEG is incomplete or has trailing data");

  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) invalid("Invalid JPEG marker");
    while (buffer[offset] === 0xff && offset < buffer.length) offset += 1;
    const marker = buffer[offset];
    offset += 1;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) break;
    if (offset + 2 > buffer.length) invalid("Invalid JPEG segment");
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) invalid("Invalid JPEG segment length");
    const isSof = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker);
    if (isSof) {
      if (length < 8) invalid("Invalid JPEG frame");
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      dimension(width);
      dimension(height);
      return { width, height };
    }
    offset += length;
  }
  invalid("JPEG contains no image frame");
}

export function validatePreviewImage(buffer: Buffer, filename: string): ValidatedImage {
  assertSafeFilename(filename);
  if (buffer.length === 0) invalid("Preview image is empty");
  if (buffer.length > MAX_IMAGE_BYTES) invalid("Preview image must be 5 MB or smaller");

  const ext = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  if (ext !== ".jpg" && ext !== ".jpeg" && ext !== ".png") invalid("Only JPG and PNG preview images are accepted");

  const expected = ext === ".png" ? "image/png" : "image/jpeg";
  if (detectMime(buffer) !== expected) invalid("Preview image content does not match its file type");

  const size = expected === "image/png" ? validatePng(buffer) : validateJpeg(buffer);
  return { mime: expected, ext: expected === "image/png" ? "png" : "jpg", ...size };
}

export async function uploadPreviewImage(
  sellerId: string,
  buffer: Buffer,
  filename: string,
): Promise<{ url: string; path: string; width: number; height: number }> {
  const image = validatePreviewImage(buffer, filename);
  const path = `sellers/${sellerId}/previews/${randomUUID()}.${image.ext}`;
  const { error } = await getSupabaseAdmin().storage.from(imageBucket()).upload(path, buffer, {
    contentType: image.mime,
    upsert: false,
  });
  if (error) throw new HttpError(500, "Could not store preview image", "image_upload_failed");
  return {
    url: `${getServerEnv().NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${imageBucket()}/${path}`,
    path,
    width: image.width,
    height: image.height,
  };
}

export async function deletePreviewImage(path: string): Promise<void> {
  await getSupabaseAdmin().storage.from(imageBucket()).remove([path]);
}
