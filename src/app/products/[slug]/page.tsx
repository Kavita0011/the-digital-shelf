import { notFound } from "next/navigation";
import Link from "next/link";
import { safePublicRead } from "@/lib/safe-data";
import { PUBLIC_PRODUCT_COLUMNS } from "@/lib/public-catalog";
import { BuyButton } from "@/components/buy-button";
import { AddToCartButton } from "@/components/cart-controls";
import { contentTypeDescription, contentTypeLabel } from "@/lib/types";
import { categoryIcon } from "@/lib/category-taxonomy";
import { getSupabaseAdmin } from "@/lib/supabase";
import { parseSlugParam } from "@/lib/query";

export const dynamic = "force-dynamic";

function safeSlug(value: string): string | null {
  try { return parseSlugParam(value); } catch { return null; }
}

export default async function ProductDetail({ params }: { params: Promise<{ slug: string }> }) {
  const slug = safeSlug((await params).slug);
  if (!slug) notFound();
  const product = await safePublicRead(
    (db) => db.from("products").select(PUBLIC_PRODUCT_COLUMNS).eq("slug", slug).eq("status", "approved").single().then((r) => r.data ?? null),
    null,
  );
  if (!product) notFound();

  // Best-effort analytics: the atomic RPC locks the row, and a counter failure
  // must never prevent buyers from seeing an approved product.
  try {
    await getSupabaseAdmin().rpc("increment_view_count", { p_product_id: product.id });
  } catch (error) {
    console.warn("Could not record product view", error);
  }

  const [seller, category] = await Promise.all([
    safePublicRead(
      (db) => db.from("seller_profiles").select("store_name,bio").eq("id", product.seller_id).single().then((r) => r.data ?? null),
      null,
    ),
    product.category_id
      ? safePublicRead(
          (db) => db.from("categories").select("name,slug").eq("id", product.category_id!).single().then((r) => r.data ?? null),
          null,
        )
      : Promise.resolve(null),
  ]);

  const contentType = product.content_type;
  const typeLabel = contentTypeLabel(contentType);
  const categoryName = category?.name ?? null;
  const tags = Array.isArray(product.tags) ? (product.tags as string[]) : [];
  const storeName = seller?.store_name ?? "Independent seller";
  const sellerInitial = storeName.trim().charAt(0).toUpperCase() || "S";

  return (
    <div className="container-page py-10">
      <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <Link className="hover:text-brand-600" href="/products">Browse products</Link>
        {categoryName && (
          <>
            <span aria-hidden>/</span>
            <Link className="hover:text-brand-600" href={`/products?category=${product.category_id}`}>{categoryName}</Link>
          </>
        )}
        <span aria-hidden>/</span>
        <span className="max-w-[16rem] truncate text-slate-700">{product.title}</span>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(340px,0.9fr)] lg:gap-14">
        <section className="lg:sticky lg:top-24 lg:self-start" aria-label="Product preview">
          <div className="card overflow-hidden rounded-3xl p-3 shadow-sm">
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gradient-to-br from-slate-100 via-white to-slate-200">
              {product.preview_image_url
                ? /* eslint-disable-next-line @next/next/no-img-element -- image is served from our own public bucket */
                  <img
                    src={product.preview_image_url}
                    alt={`Preview of ${product.title}`}
                    className="h-full w-full object-cover"
                  />
                : (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                    <span aria-hidden className="text-4xl">{categoryIcon(category?.slug)}</span>
                    <span className="text-sm">Preview image</span>
                  </div>
                )}
              <div className="absolute left-4 top-4 flex flex-wrap gap-2">
                <span className="badge bg-white/90 text-brand-700 shadow-sm backdrop-blur">{typeLabel}</span>
                {product.is_featured && <span className="badge bg-amber-100 text-amber-800 shadow-sm">Featured</span>}
              </div>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-2"><span aria-hidden className="text-brand-600">✓</span> Malware scanned</span>
            <span className="inline-flex items-center gap-2"><span aria-hidden className="text-brand-600">✓</span> Admin approved</span>
            <span className="inline-flex items-center gap-2"><span aria-hidden className="text-brand-600">✓</span> Instant download</span>
          </div>
        </section>

        <section>
          <div className="flex flex-wrap items-center gap-2">
            {categoryName && (
              <Link className="badge bg-slate-100 text-slate-600 hover:bg-slate-200" href={`/products?category=${product.category_id}`}>
                <span aria-hidden className="mr-1">{categoryIcon(category?.slug)}</span>{categoryName}
              </Link>
            )}
            <span className="text-xs text-slate-400">Digital download</span>
          </div>

          <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">{product.title}</h1>
          <p className="mt-4 text-base leading-relaxed text-slate-600 sm:text-lg">{product.short_description}</p>

          <div className="card mt-7 rounded-2xl p-5 shadow-sm">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Price</p>
                <p className="mt-1 text-3xl font-bold text-ink">
                  {Number(product.price) === 0 ? "Free" : `${Number(product.price)} credits`}
                </p>
              </div>
              <p className="text-right text-xs leading-5 text-slate-500">
                {Number(product.price) === 0
                  ? <>No payment required<br />Free download after checkout</>
                  : <>1 credit = $0.01<br />Pay with credits at checkout</>}
              </p>
            </div>
            <div className="mt-5 grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
              <BuyButton productId={product.id} free={Number(product.price) === 0} />
              <AddToCartButton productId={product.id} />
            </div>
            <p className="mt-3 text-xs text-slate-500">
              {Number(product.price) === 0 ? "Free checkout · No card or credits needed" : "Secure checkout · No card needed for products"}
            </p>
          </div>

          <div className="mt-9">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">About this product</h2>
            <div className="prose mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">{product.description}</div>
          </div>

          <div className="mt-7 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">At a glance</h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">Format</dt>
                <dd className="mt-0.5 font-medium text-slate-800">{typeLabel}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Delivery</dt>
                <dd className="mt-0.5 font-medium text-slate-800">Instant download after purchase</dd>
              </div>
              {product.file_format && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Primary file</dt>
                  <dd className="mt-0.5 font-medium uppercase text-slate-800">{String(product.file_format)}</dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Included</dt>
                <dd className="mt-0.5 text-slate-700">{contentTypeDescription(contentType)}</dd>
              </div>
            </dl>
          </div>

          {tags.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {tags.map((tag) => <span className="badge bg-slate-100 text-slate-600" key={tag}>{tag}</span>)}
            </div>
          )}

          <div className="mt-9 flex items-start gap-3 border-t pt-6">
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-600/10 text-sm font-bold text-brand-700">
              {sellerInitial}
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Sold by a vetted seller</p>
              <h2 className="mt-1 font-semibold text-ink">{storeName}</h2>
              {seller?.bio && <p className="mt-1 text-sm leading-6 text-slate-500">{seller.bio}</p>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
