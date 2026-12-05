"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/client-api";

export function BuyButton({ productId, free = false }: { productId: string; free?: boolean }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function buy() {
    setLoading(true); setError("");
    try {
      const data = await apiFetch<{ redirectUrl: string }>("/api/checkout", {
        method: "POST",
        body: JSON.stringify({ items: [{ productId }] }),
      });
      window.location.href = data.redirectUrl;
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }
  return (
    <div className="w-full">
      <button className="btn h-10 w-full" onClick={buy} disabled={loading}>
        {loading ? "Processing…" : free ? "Get for free" : "Buy with credits"}
      </button>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
