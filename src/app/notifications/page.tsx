"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/client-api";
import { emitNotificationsChanged } from "@/lib/notification-events";
import type { Notification, NotificationList, NotificationType, NotificationView } from "@/lib/types";

type NotificationMutationResponse = NotificationList & { updated: boolean };

interface InboxFilters {
  view: NotificationView;
  type: NotificationType | "";
  offset: number;
}

const PAGE_SIZE = 10;

const TYPE_LABELS: Record<NotificationType, string> = {
  order: "Order",
  payment: "Payment",
  credit: "Credits",
  product: "Product",
  seller: "Seller",
  report: "Report",
  account: "Account",
  system: "System",
};

const TABS: Array<{ value: NotificationView; label: string }> = [
  { value: "unread", label: "Unread" },
  { value: "all", label: "All" },
  { value: "archive", label: "Archive" },
];

function buildQuery(filters: InboxFilters): string {
  const params = new URLSearchParams({
    view: filters.view,
    limit: String(PAGE_SIZE),
    offset: String(filters.offset),
  });
  if (filters.type) params.set("type", filters.type);
  return `?${params.toString()}`;
}

function fullDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function relativeTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : formatDistanceToNowStrict(date, { addSuffix: true });
}

export default function NotificationsPage() {
  const router = useRouter();
  const [view, setView] = useState<NotificationView>("all");
  const [type, setType] = useState<NotificationType | "">("");
  const [data, setData] = useState<NotificationList | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const listQuery = useMemo(() => buildQuery({ view, type, offset: 0 }), [view, type]);
  const mutationQuery = useMemo(
    () => buildQuery({ view, type, offset: data?.offset ?? 0 }),
    [view, type, data?.offset],
  );

  const applyData = useCallback((next: NotificationList) => {
    setData(next);
    emitNotificationsChanged(next.unreadCount);
  }, []);

  const load = useCallback(async () => {
    setError("");
    try {
      applyData(await apiFetch<NotificationList>(`/api/notifications${listQuery}`));
    } catch (err) {
      setError((err as Error).message);
    }
  }, [applyData, listQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  async function mutate(payload: Record<string, unknown>): Promise<NotificationMutationResponse | null> {
    setBusy(true);
    setError("");
    try {
      const result = await apiFetch<NotificationMutationResponse>(`/api/notifications${mutationQuery}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      applyData(result);
      return result;
    } catch (err) {
      setError((err as Error).message);
      await load();
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function openNotification(notification: Notification, href: string) {
    if (!notification.read_at) {
      try {
        const result = await apiFetch<NotificationMutationResponse>(`/api/notifications${mutationQuery}`, {
          method: "PATCH",
          body: JSON.stringify({ id: notification.id, read: true }),
        });
        applyData(result);
      } catch {
        // Navigation still succeeds; the bell will refresh on its own poll.
      }
    }
    router.push(href);
  }

  async function loadMore() {
    if (!data?.hasMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const nextOffset = data.offset + data.notifications.length;
      const next = await apiFetch<NotificationList>(
        `/api/notifications${buildQuery({ view, type, offset: nextOffset })}`,
      );
      setData((current) => {
        if (!current) return next;
        const seen = new Set(current.notifications.map((item) => item.id));
        const added = next.notifications.filter((item) => !seen.has(item.id));
        return {
          ...next,
          notifications: [...current.notifications, ...added],
          offset: current.offset,
          hasMore: next.hasMore,
        };
      });
      emitNotificationsChanged(next.unreadCount);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (error && !data) {
    return (
      <div className="container-page max-w-3xl py-12" role="alert">
        <h1 className="text-3xl font-bold">Notifications</h1>
        <p className="card mt-6 p-6 text-sm text-red-600">{error}</p>
        <button className="btn-ghost mt-4" onClick={() => void load()}>Try again</button>
      </div>
    );
  }

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;
  const emptyMessage = view === "archive"
    ? "Nothing archived yet."
    : view === "unread"
      ? "No unread notifications. Switch to All to see your history."
      : "No notifications yet.";

  return (
    <div className="container-page max-w-3xl py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-xl" aria-hidden="true">🔔</span>
          <div>
            <h1 className="text-2xl font-bold">Notifications</h1>
            <p className="mt-1 text-sm text-slate-600">
              {unreadCount > 0 ? `${unreadCount} unread` : "You are all caught up"}
              <span className="mx-2 text-slate-300">·</span>
              <span className="text-slate-500">Important updates only</span>
            </p>
          </div>
        </div>
        {view !== "archive" && unreadCount > 0 && (
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={() => void mutate({ all: true, read: true })}
          >
            {busy ? "Working…" : "Mark all read"}
          </button>
        )}
      </div>

      {error && <p className="mt-4 text-sm text-red-600" role="alert">{error}</p>}

      <div className="card mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-3">
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                  view === tab.value ? "bg-white text-brand-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
                onClick={() => setView(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <select
            aria-label="Filter notifications by type"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            value={type}
            onChange={(event) => setType(event.target.value as NotificationType | "")}
          >
            <option value="">All types</option>
            {(Object.keys(TYPE_LABELS) as NotificationType[]).map((value) => (
              <option key={value} value={value}>{TYPE_LABELS[value]}</option>
            ))}
          </select>
        </div>

        {!data ? (
          <p className="p-6 text-slate-500">Loading…</p>
        ) : notifications.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">{emptyMessage}</p>
        ) : (
          <ul className="divide-y">
            {notifications.map((notification) => {
              const href = notification.link?.startsWith("/") ? notification.link : null;
              const archived = Boolean(notification.archived_at);
              return (
                <li
                  key={notification.id}
                  className={`px-4 py-3 ${notification.read_at || archived ? "" : "bg-brand-50/30"}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-2 h-2 w-2 shrink-0 rounded-full ${
                        notification.read_at || archived ? "bg-slate-200" : "bg-brand-600"
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-slate-900">{notification.title}</span>
                        <span className="text-xs text-slate-500">{TYPE_LABELS[notification.type] ?? notification.type}</span>
                      </div>
                      {notification.body && (
                        <p className="mt-0.5 truncate text-sm text-slate-600" title={notification.body}>
                          {notification.body}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-slate-400" title={fullDate(notification.created_at)}>
                        {relativeTime(notification.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
                      {href && (
                        <Link
                          href={href}
                          className="font-medium text-brand-600 hover:underline"
                          onClick={(event) => {
                            event.preventDefault();
                            void openNotification(notification, href);
                          }}
                        >
                          Open
                        </Link>
                      )}
                      {archived ? (
                        <button
                          type="button"
                          className="font-medium text-slate-600 hover:text-brand-600 disabled:opacity-50"
                          disabled={busy}
                          onClick={() => void mutate({ id: notification.id, archived: false })}
                        >
                          Restore
                        </button>
                      ) : (
                        <>
                          {!notification.read_at && (
                            <button
                              type="button"
                              className="font-medium text-slate-600 hover:text-brand-600 disabled:opacity-50"
                              disabled={busy}
                              onClick={() => void mutate({ id: notification.id, read: true })}
                            >
                              Mark read
                            </button>
                          )}
                          <button
                            type="button"
                            className="font-medium text-slate-500 hover:text-brand-600 disabled:opacity-50"
                            disabled={busy}
                            onClick={() => void mutate({ id: notification.id, archived: true })}
                          >
                            Archive
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {data?.hasMore && (
        <button
          type="button"
          className="btn-ghost mt-4 w-full"
          disabled={loadingMore}
          onClick={() => void loadMore()}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
