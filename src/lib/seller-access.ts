import { getSupabaseAdmin } from "./supabase";
import { HttpError, isAdmin } from "./auth";
import type { AuthenticatedUser } from "./types";

/**
 * Catalog creation/edit/upload is available to sellers and to real admins.
 * Impersonation stays view-only, so a super admin who is viewing another role
 * cannot create products under that identity.
 */
export function canManageCatalog(user: AuthenticatedUser) {
  if (user.impersonating) return false;
  return user.role === "seller" || isAdmin(user.role);
}

/**
 * Resolve the product owner for catalog actions. Admins get an approved seller
 * profile on first use so their products have a real owner for orders, payouts
 * and storage paths; no seller credentials or fake identity are involved.
 */
export async function sellerProfileFor(user: AuthenticatedUser) {
  if (!canManageCatalog(user)) {
    throw new HttpError(403, "Only sellers and admins can manage products", "forbidden");
  }

  const db = getSupabaseAdmin();
  const columns = "id,upload_limit,verification_status";
  let { data: seller } = await db.from("seller_profiles").select(columns).eq("user_id", user.id).maybeSingle();

  if (!seller && isAdmin(user.realRole) && !user.impersonating) {
    const { data: created, error } = await db.from("seller_profiles").insert({
      user_id: user.id,
      store_name: "The Digital Shelf Admin",
      verification_status: "approved",
    }).select(columns).maybeSingle();
    if (error && error.code !== "23505") throw error;
    seller = created ?? (await db.from("seller_profiles").select(columns).eq("user_id", user.id).maybeSingle()).data;
  }

  if (!seller) throw new HttpError(403, "Seller profile required", "seller_required");
  if (seller.verification_status !== "approved") {
    throw new HttpError(403, "Seller account not approved", "seller_not_approved");
  }
  return seller;
}
