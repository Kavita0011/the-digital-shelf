import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api";
import { assertCsrf } from "@/lib/csrf";
import { requireUser, HttpError } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase";
import { productDraftSchema } from "@/lib/validation";
import { parseUuidParam } from "@/lib/query";
import { audit } from "@/lib/audit";

function slugify(title: string) {
  return `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
}

/** Case/whitespace-insensitive comparison so "The PCOS Reset" cannot be uploaded twice. */
function normalizeTitle(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

async function sellerIdFor(userId: string) {
  const { data } = await getSupabaseAdmin().from("seller_profiles").select("id,upload_limit,verification_status").eq("user_id", userId).single();
  if (!data) throw new HttpError(403, "Seller profile required", "seller_required");
  if (data.verification_status !== "approved") throw new HttpError(403, "Seller account not approved", "seller_not_approved");
  return data;
}

export const GET = route(async () => {
  const user = await requireUser();
  if (user.role !== "seller") throw new HttpError(403, "Sellers only", "forbidden");
  const seller = await sellerIdFor(user.id);
  const { data, error } = await getSupabaseAdmin()
    .from("products")
    .select("id,title,slug,status,price,currency,category_id,content_type,file_format,file_size,created_at")
    .eq("seller_id", seller.id).order("created_at", { ascending: false });
  if (error) throw error;
  return ok(data);
});

export const POST = route(async (req: NextRequest) => {
  assertCsrf(req);
  const user = await requireUser();
  if (user.role !== "seller") throw new HttpError(403, "Sellers only", "forbidden");

  const keyHeader = req.headers.get("x-idempotency-key");
  if (!keyHeader) throw new HttpError(400, "Upload key is required. Reload the page and try again.", "idempotency_key_required");
  const draftKey = parseUuidParam(keyHeader, "upload key");

  await rateLimit(`product-create:${user.id}`, 15, 60 * 60 * 1000);
  const body = productDraftSchema.parse(await req.json());
  const seller = await sellerIdFor(user.id);
  const db = getSupabaseAdmin();

  const patch = {
    title: body.title,
    description: body.description,
    short_description: body.shortDescription,
    category_id: body.categoryId,
    content_type: body.contentType,
    tags: body.tags,
    price: body.price,
    currency: body.currency,
    license_type: body.licenseType,
    preview_image_url: body.previewImageUrl ?? null,
    refund_policy: body.refundPolicy,
    copyright_confirmed: body.copyrightConfirmed,
    safety_policy_confirmed: body.safetyPolicyConfirmed,
    status: "draft",
    // A retried details step invalidates any earlier file/scan, just like PATCH.
    file_id: null,
    file_format: null,
    file_size: null,
    file_checksum: null,
  };

  async function reuseDraft(id: string, reason: "retry" | "duplicate_title") {
    const { data, error } = await db.from("products")
      .update({ ...patch, draft_key: draftKey })
      .eq("id", id).select().single();
    if (error) throw error;
    await audit({
      actorId: user.id, actorRole: user.role, action: "product.draft_reused",
      targetType: "product", targetId: id,
      metadata: { draftKey, reason },
    });
    return ok(data);
  }

  // One key belongs to one draft flow. A repeated POST (double click, refresh,
  // back/next) updates that same row instead of inserting a second product.
  // The title check also stops a brand-new flow from uploading an existing
  // product again under a slightly different title.
  const { data: sellerProducts, error: productsError } = await db
    .from("products")
    .select("id,title,status,draft_key")
    .eq("seller_id", seller.id)
    .neq("status", "removed");
  if (productsError) throw productsError;

  const titleKey = normalizeTitle(body.title);
  const keyMatch = sellerProducts?.find((p) => p.draft_key === draftKey);
  const titleMatch = sellerProducts?.find((p) => normalizeTitle(String(p.title ?? "")) === titleKey);
  const existing = keyMatch ?? titleMatch;

  if (existing) {
    const closedKey = Boolean(keyMatch);
    if (existing.status !== "draft") {
      const busy = ["uploading", "scanning"].includes(String(existing.status));
      throw new HttpError(
        409,
        busy
          ? "This upload is still being scanned. Finish it from My products before starting another."
          : closedKey
            ? "This upload was already submitted. Start a new product."
            : "You already have a product with this title. Edit it instead of uploading again.",
        busy ? "draft_busy" : closedKey ? "draft_closed" : "duplicate_title",
      );
    }
    return reuseDraft(existing.id, closedKey ? "retry" : "duplicate_title");
  }

  const [{ count, error: countError }, { data: setting, error: settingError }] = await Promise.all([
    db.from("products").select("id", { count: "exact", head: true }).eq("seller_id", seller.id),
    db.from("settings").select("value").eq("key", "max_products_per_seller").single(),
  ]);
  if (countError) throw countError;
  if (settingError && settingError.code !== "PGRST116") throw settingError;
  const max = Math.min(seller.upload_limit, Number(setting?.value ?? 25));
  if ((count ?? 0) >= max) throw new HttpError(403, "Product limit reached", "limit_reached");

  const { data: product, error } = await db.from("products").insert({
    ...patch,
    seller_id: seller.id,
    slug: slugify(body.title),
    draft_key: draftKey,
  }).select().single();

  if (error?.code === "23505") {
    // A concurrent retry won the unique-key race; return the winning draft.
    const { data: raced } = await db.from("products")
      .select("id,status,title,draft_key")
      .eq("seller_id", seller.id).eq("draft_key", draftKey).maybeSingle();
    if (raced) {
      if (raced.status !== "draft") throw new HttpError(409, "This upload was already submitted. Start a new product.", "draft_closed");
      return reuseDraft(raced.id, "retry");
    }
  }
  if (error) throw error;

  await audit({ actorId: user.id, actorRole: user.role, action: "product.created", targetType: "product", targetId: product.id });
  return ok(product, 201);
});
