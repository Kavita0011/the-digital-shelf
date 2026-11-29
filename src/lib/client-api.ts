"use client";

async function getCsrfToken(): Promise<string> {
  const res = await fetch("/api/csrf", { credentials: "same-origin", cache: "no-store" });
  if (!res.ok) throw new Error("Could not start a secure request. Refresh the page and try again.");
  const json = await res.json().catch(() => null);
  if (!json?.ok || !json.token) throw new Error("Could not start a secure request. Refresh the page and try again.");
  return json.token as string;
}

/**
 * Kept as a no-op for callers that used to clear a cached token. Tokens are now
 * fetched fresh for every mutation, so there is no client cache to invalidate.
 */
export function clearCsrfTokenCache(): void {}

/** Error thrown for a failed API call, carrying the server's stable error code. */
export interface ApiFetchError extends Error {
  code?: string;
}

function apiError(json: unknown, status: number): ApiFetchError {
  const error = (json as { error?: { code?: string; message?: string } } | null)?.error;
  return Object.assign(
    new Error(error?.message ?? `Request failed (${status})`),
    error?.code ? { code: error.code } : {},
  );
}

/** Client fetch helper that attaches a fresh CSRF token to every mutation. */
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const isMutation = Boolean(init.method) && init.method !== "GET";
  const headers = new Headers(init.headers);
  // FormData must keep its generated multipart boundary; setting JSON here
  // would make the server unable to parse the image upload.
  if (!(init.body instanceof FormData)) headers.set("content-type", "application/json");
  if (isMutation) headers.set("x-csrf-token", await getCsrfToken());

  const res = await fetch(url, { ...init, credentials: "same-origin", headers });
  const json = await res.json().catch(() => null);

  // Retry only a stale CSRF token. A genuine 403 (for example forbidden or
  // insufficient permissions) must not replay a non-idempotent mutation.
  if (isMutation && res.status === 403 && json?.error?.code === "csrf_failed") {
    headers.set("x-csrf-token", await getCsrfToken());
    const retry = await fetch(url, { ...init, credentials: "same-origin", headers });
    const retryJson = await retry.json().catch(() => null);
    if (!retryJson?.ok) throw apiError(retryJson, retry.status);
    return retryJson.data as T;
  }

  if (!json?.ok) throw apiError(json, res.status);
  return json.data as T;
}
