import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { ALLOWED_MIME_TYPES } from "../../src/lib/types";

config({ path: ".env.local" });

/** Idempotently create the private product-file bucket and public preview bucket. */
async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local");
  }
  const supabase = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const privateBucket = process.env.SUPABASE_STORAGE_BUCKET || "product-files";
  const publicBucket = process.env.SUPABASE_IMAGES_BUCKET || "product-images";

  const { data: existingPrivate } = await supabase.storage.getBucket(privateBucket);
  if (existingPrivate) {
    console.log(`Private bucket '${privateBucket}' already exists.`);
  } else {
    const { error } = await supabase.storage.createBucket(privateBucket, {
      public: false,
      fileSizeLimit: Number(process.env.MAX_UPLOAD_BYTES ?? 26_214_400),
      allowedMimeTypes: [...ALLOWED_MIME_TYPES],
    });
    if (error) throw error;
    console.log(`Created private bucket '${privateBucket}'.`);
  }

  const { data: existingPublic } = await supabase.storage.getBucket(publicBucket);
  if (existingPublic) {
    console.log(`Public bucket '${publicBucket}' already exists.`);
    return;
  }
  const { error } = await supabase.storage.createBucket(publicBucket, {
    public: true,
    fileSizeLimit: 5 * 1024 * 1024,
    allowedMimeTypes: ["image/jpeg", "image/png"],
  });
  if (error) throw error;
  console.log(`Created public bucket '${publicBucket}'.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
