import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import type {
  Notification,
  NotificationList,
  NotificationSummary,
  NotificationType,
  NotificationView,
} from "@/lib/types";

const patchSchema = z
  .object({
    id: z.string().uuid().optional(),
    all: z.boolean().optional(),
    read: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine((value) => value.all === true || Boolean(value.id), {
    message: "Provide a notification id or set all to true",
  })
  .refine((value) => value.read !== undefined || value.archived !== undefined, {
    message: "Provide a read or archive change",
  })
  .refine((value) => value.all !== true || (value.read === true && value.archived === undefined), {
    message: "Mark all read is the only bulk change",
  });

const NOTIFICATION_COLUMNS = "id,type,title,body,link,read_at,archived_at,created_at";
const NOTIFICATION_TYPES: NotificationType[] = [
  "order", "payment", "credit", "product", "seller", "report", "account", "system",
];
const VIEWS: NotificationView[] = ["unread", "all", "archive"];
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const MAX_OFFSET = 10_000;

interface NotificationFilters {
  view: NotificationView;
  type: NotificationType | null;
  limit: number;
  offset: number;
}

function readFilters(params: URLSearchParams): NotificationFilters {
  const viewParam = params.get("view");
  const typeParam = params.get("type");
  const limit = Number(params.get("limit") ?? DEFAULT_LIMIT);
  const offset = Number(params.get("offset") ?? 0);

  return {
    view: VIEWS.includes(viewParam as NotificationView) ? (viewParam as NotificationView) : "all",
    type: NOTIFICATION_TYPES.includes(typeParam as NotificationType) ? (typeParam as NotificationType) : null,
    limit: Number.isInteger(limit) ? Math.min(MAX_LIMIT, Math.max(1, limit)) : DEFAULT_LIMIT,
    offset: Number.isInteger(offset) ? Math.min(MAX_OFFSET, Math.max(0, offset)) : 0,
  };
}

/** Notifications are always scoped to the signed-in user, never to a supplied id. */
async function loadNotifications(userId: string, filters: NotificationFilters): Promise<NotificationList> {
  const db = getSupabaseAdmin();

  function scopedQuery(columns: string, options?: { count?: "exact"; head?: boolean }) {
    let query = db.from("notifications")
      .select(columns, options)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (filters.view === "archive") {
      query = query.not("archived_at", "is", null);
    } else {
      query = query.is("archived_at", null);
      if (filters.view === "unread") query = query.is("read_at", null);
    }
    if (filters.type) query = query.eq("type", filters.type);
    return query;
  }

  // Count before paging: PostgREST rejects a range that starts past the end
  // of a result set, and an empty later page must still be a valid page.
  const [unread, countResult] = await Promise.all([
    db.from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("archived_at", null)
      .is("read_at", null),
    scopedQuery("id", { count: "exact", head: true }),
  ]);
  if (unread.error) throw unread.error;
  if (countResult.error) throw countResult.error;

  const total = countResult.count ?? 0;
  if (filters.offset >= total) {
    return {
      notifications: [],
      unreadCount: unread.count ?? 0,
      total,
      offset: filters.offset,
      limit: filters.limit,
      hasMore: false,
    };
  }

  const list = await scopedQuery(NOTIFICATION_COLUMNS)
    .range(filters.offset, filters.offset + filters.limit - 1);
  if (list.error) throw list.error;

  const rows = (list.data ?? []) as unknown as Notification[];
  return {
    notifications: rows,
    unreadCount: unread.count ?? 0,
    total,
    offset: filters.offset,
    limit: filters.limit,
    hasMore: filters.offset + rows.length < total,
  };
}

async function loadUnreadCount(userId: string): Promise<NotificationSummary> {
  const { count, error } = await getSupabaseAdmin()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .is("archived_at", null)
    .is("read_at", null);
  if (error) throw error;
  return { unreadCount: count ?? 0 };
}

export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const params = req.nextUrl.searchParams;

  if (params.get("summary") === "1") return ok(await loadUnreadCount(user.id));
  return ok(await loadNotifications(user.id, readFilters(params)));
});

export const PATCH = route(async (req: NextRequest) => {
  const user = await requireUser();
  const body = patchSchema.parse(await req.json());
  const db = getSupabaseAdmin();

  const patch: { read_at?: string | null; archived_at?: string | null } = {};
  if (body.read === true) patch.read_at = new Date().toISOString();
  if (body.read === false) patch.read_at = null;
  if (body.archived === true) patch.archived_at = new Date().toISOString();
  if (body.archived === false) patch.archived_at = null;

  let query = db.from("notifications")
    .update(patch)
    .eq("user_id", user.id);

  if (body.all === true) {
    query = query.is("archived_at", null).is("read_at", null);
  } else {
    query = query.eq("id", body.id!);
  }

  const { error } = await query;
  if (error) throw error;

  // Return fresh state so the caller never has to guess whether the badge or
  // row highlight changed. This also makes mutations idempotent.
  const result = await loadNotifications(user.id, readFilters(req.nextUrl.searchParams));
  return ok({ updated: true, ...result });
});
