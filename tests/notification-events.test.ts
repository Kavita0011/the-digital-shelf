import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { emitNotificationsChanged, NOTIFICATIONS_CHANGED_EVENT } from "../src/lib/notification-events";

test("notification changes broadcast the new unread count", () => {
  const events: Array<{ type: string; detail: unknown }> = [];
  const global = globalThis as Record<string, unknown>;
  const previousWindow = global.window;
  const previousCustomEvent = global.CustomEvent;

  global.CustomEvent = class {
    constructor(public type: string, public init: { detail?: unknown } = {}) {}
    get detail() { return this.init.detail; }
  };
  global.window = {
    dispatchEvent(event: { type: string; detail: unknown }) {
      events.push(event);
      return true;
    },
  };

  try {
    emitNotificationsChanged(4);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, NOTIFICATIONS_CHANGED_EVENT);
    assert.deepEqual(events[0].detail, { unreadCount: 4 });
  } finally {
    global.window = previousWindow;
    global.CustomEvent = previousCustomEvent;
  }
});

test("mark-read API returns refreshed state and the bell subscribes to changes", () => {
  const root = process.cwd();
  const api = readFileSync(join(root, "src/app/api/notifications/route.ts"), "utf8");
  const bell = readFileSync(join(root, "src/components/notification-bell.tsx"), "utf8");
  const page = readFileSync(join(root, "src/app/notifications/page.tsx"), "utf8");

  assert.match(api, /return ok\(\{ updated: true, \.\.\.result \}\)/);
  assert.match(bell, /usePathname/);
  assert.match(bell, /NOTIFICATIONS_CHANGED_EVENT/);
  assert.match(bell, /visibilitychange/);
  assert.match(page, /applyData\(result\)/);
});

test("notification API supports a lightweight summary, views, filters and paging", () => {
  const source = readFileSync(join(process.cwd(), "src/app/api/notifications/route.ts"), "utf8");

  assert.match(source, /params\.get\("summary"\) === "1"/);
  assert.match(source, /loadUnreadCount\(user\.id\)/);
  assert.match(source, /VIEWS: NotificationView\[\] = \["unread", "all", "archive"\]/);
  assert.match(source, /query\.not\("archived_at", "is", null\)/);
  assert.match(source, /query\.is\("archived_at", null\)/);
  assert.match(source, /filters\.type\) query = query\.eq\("type", filters\.type\)/);
  assert.match(source, /range\(filters\.offset, filters\.offset \+ filters\.limit - 1\)/);
  assert.match(source, /if \(filters\.offset >= total\)/);
  assert.match(source, /hasMore: filters\.offset \+ rows\.length < total/);
  assert.match(source, /if \(body\.archived === true\) patch\.archived_at = new Date\(\)\.toISOString\(\)/);
  assert.match(source, /if \(body\.archived === false\) patch\.archived_at = null/);
});

test("notification inbox is concise, paginated and archivable, and the bell uses the summary", () => {
  const root = process.cwd();
  const page = readFileSync(join(root, "src/app/notifications/page.tsx"), "utf8");
  const bell = readFileSync(join(root, "src/components/notification-bell.tsx"), "utf8");

  assert.match(page, /formatDistanceToNowStrict/);
  assert.match(page, /Important updates only/);
  assert.match(page, /truncate text-sm text-slate-600/);
  assert.match(page, /\{ value: "unread", label: "Unread" \}/);
  assert.match(page, /\{ value: "archive", label: "Archive" \}/);
  assert.match(page, /Filter notifications by type/);
  assert.match(page, /Load more/);
  assert.match(page, /Restore/);
  assert.match(page, /openNotification/);
  assert.match(bell, /fetch\("\/api\/notifications\?summary=1"/);
  assert.match(bell, /ring-2 ring-white/);
});
