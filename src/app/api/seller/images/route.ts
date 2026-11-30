import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth";
import { uploadPreviewImage } from "@/lib/product-images";
import { rateLimit } from "@/lib/rate-limit";
import { sellerProfileFor } from "@/lib/seller-access";

/**
 * Seller preview image upload. The client receives only the resulting public
 * URL; the file never goes to a third-party host and the bucket path is always
 * derived from the authenticated seller id.
 */
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser();
  const seller = await sellerProfileFor(user);
  await rateLimit(`preview-image:${user.id}`, 30, 60 * 60 * 1000);

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a JPG or PNG image", "file_required");
  if (file.size === 0) throw new HttpError(400, "Image is empty", "empty_file");

  const buffer = Buffer.from(await file.arrayBuffer());
  const image = await uploadPreviewImage(String(seller.id), buffer, file.name);
  return ok(image, 201);
});
