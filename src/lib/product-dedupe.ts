import { getSupabaseAdmin } from "./supabase";
import { audit } from "./audit";
import type { AuthenticatedUser } from "./types";

/**
 * A resubmission must replace earlier versions of the same seller's product.
 * Titles are compared case- and whitespace-insensitively so "The PCOS Reset"
 * and "the pcos reset" cannot both stay live.
 */
export function normalizeProductTitle(title: string) {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

/** `removed` is already delisted; busy uploads are left alone to finish. */
const SUPERSEDED_STATUSES = ["pending_review", "approved", "hidden"];

export async function supersedeDuplicateProducts(
  actor: AuthenticatedUser,
  sellerId: string,
  keepId: string,
  title: string,
) {
  const db = getSupabaseAdmin();
  const { data, error } = await db
    .from("products")
    .select("id,title,status")
    .eq("seller_id", sellerId)
    .neq("id", keepId)
    .in("status", SUPERSEDED_STATUSES);
  if (error) throw error;

  const titleKey = normalizeProductTitle(title);
  const duplicates = (data ?? []).filter(
    (row) => normalizeProductTitle(String(row.title ?? "")) === titleKey,
  );

  for (const duplicate of duplicates) {
    // Soft delist: paid orders, downloads and credit history keep their FK.
    // Clearing approval metadata stops old approvals from looking current.
    const { error: updateError } = await db
      .from("products")
      .update({
        status: "removed",
        approved_at: null,
        approved_by: null,
        is_featured: false,
      })
      .eq("id", duplicate.id)
      .eq("status", duplicate.status);
    if (updateError) throw updateError;

    await audit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "product.superseded",
      targetType: "product",
      targetId: duplicate.id,
      metadata: { supersededBy: keepId, from: duplicate.status, to: "removed" },
    });
  }

  return duplicates.map((row) => row.id);
}
