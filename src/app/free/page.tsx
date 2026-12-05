import Link from "next/link";
import { safePublicRead } from "@/lib/safe-data";
import { ProductCard } from "@/components/product-card";
import { Pagination, pageHref, parsePageParam, type PageSearchParams } from "@/components/pagination";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Free library",
  description: "Free public-domain classics and original study notes, with no payment required.",
};

const PAGE_SIZE = 24;

export default async function FreeLibraryPage({ searchParams }: { searchParams: Promise<PageSearchParams> }) {
  const params = await searchParams;
  const page = parsePageParam(params.page);
  const from = (page - 1) * PAGE_SIZE;

  const { products, total } = await safePublicRead(
    async (db) => {
      const { data, count } = await db.from("products")
        .select("id,title,slug,short_description,price,currency,preview_image_url,content_type", { count: "exact" })
        .eq("status", "approved")
        .eq("price", 0)
        .order("created_at", { ascending: false })
        .range(from, from + PAGE_SIZE - 1);
      return { products: (data ?? []) as Array<Record<string, unknown>>, total: count ?? 0 };
    },
    { products: [] as Array<Record<string, unknown>>, total: 0 },
  );

  return (
    <div className="container-page py-12">
      <p className="badge bg-emerald-600/10 text-emerald-700">No payment required</p>
      <h1 className="mt-4 text-3xl font-bold">Free library</h1>
      <p className="mt-2 max-w-2xl text-slate-600">
        Public-domain classics and original study notes, free to download. A free account is still needed so we can issue a secure, purchase-bound download link.
      </p>
      <div className="mt-4 flex flex-wrap gap-3 text-sm font-semibold text-brand-600">
        <Link className="hover:underline" href="/products">Browse everything</Link>
        <Link className="hover:underline" href="/categories">Shop by category</Link>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {products.map((product) => <ProductCard key={String(product.id)} product={product} />)}
      </div>

      {products.length === 0 && (
        <div className="card mt-8 p-8 text-center">
          <p className="font-semibold">The free shelf is being restocked.</p>
          <p className="mt-1 text-sm text-slate-500">New free classics and study notes appear here after review.</p>
          <Link className="btn mt-4" href="/products">Browse paid and free products</Link>
        </div>
      )}

      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        makeHref={(targetPage) => pageHref("/free", params, targetPage)}
        noun="free products"
      />
    </div>
  );
}
