import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/admin-db";
import { uploadPreviewImage } from "@/lib/product-images";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Seller preview image upload. The client receives only the resulting public
 * URL; the file never goes to a third-party host and the bucket path is always
 * derived from the authenticated seller id.
 */
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser();
  if (user.role !== "seller") throw new HttpError(403, "Sellers only", "forbidden");
  await rateLimit(`preview-image:${user.id}`, 30, 60 * 60 * 1000);

  const { data: seller } = await getSupabaseAdmin()
    .from("seller_profiles")
    .select("id,verification_status")
    .eq("user_id", user.id)
    .single();
  if (!seller) throw new HttpError(403, "Seller profile required", "seller_required");
  if (seller.verification_status !== "approved") throw new HttpError(403, "Seller account not approved", "seller_not_approved");

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a JPG or PNG image", "file_required");
  if (file.size === 0) throw new HttpError(400, "Image is empty", "empty_file");

  const buffer = Buffer.from(await file.arrayBuffer());
  const image = await uploadPreviewImage(String(seller.id), buffer, file.name);
  return ok(image, 201);
});
