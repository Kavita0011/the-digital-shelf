import Link from "next/link";
import { safePublicRead } from "@/lib/safe-data";
import { PUBLIC_CATEGORY_COLUMNS } from "@/lib/public-catalog";
import { categoryIcon } from "@/lib/category-taxonomy";
import { ProductCard } from "@/components/product-card";

export const dynamic = "force-dynamic";

interface CategoryView {
  id: string;
  name: string;
  slug: string;
}

type ProductView = Record<string, unknown>;

const FEATURED_CATEGORY_SLUGS = [
  "templates-productivity",
  "notes-study-guides",
  "ebooks-guides",
  "planners-printables",
  "ai-tech-tools",
  "business-finance-tools",
];

export default async function Home() {
  const { products, categories, counts } = await safePublicRead(
    async (db) => {
      const [productResult, categoryResult] = await Promise.all([
        db.from("products")
          .select("id,title,slug,short_description,price,currency,preview_image_url,content_type")
          .eq("status", "approved")
          .order("is_featured", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(8),
        db.from("categories").select(PUBLIC_CATEGORY_COLUMNS),
      ]);
      const totals: Record<string, number> = {};
      for (const row of categoryResult.data ?? []) {
        totals[row.id] = 0;
      }
      const { data: counted } = await db.from("products").select("category_id").eq("status", "approved");
      for (const row of counted ?? []) {
        if (row.category_id) totals[row.category_id] = (totals[row.category_id] ?? 0) + 1;
      }
      return {
        products: (productResult.data ?? []) as ProductView[],
        categories: (categoryResult.data ?? []) as CategoryView[],
        counts: totals,
      };
    },
    { products: [] as ProductView[], categories: [] as CategoryView[], counts: {} as Record<string, number> },
  );

  const featuredCategories = [
    ...FEATURED_CATEGORY_SLUGS
      .map((slug) => categories.find((c) => c.slug === slug))
      .filter((c): c is CategoryView => Boolean(c)),
    ...categories.filter((c) => !FEATURED_CATEGORY_SLUGS.includes(c.slug)),
  ].slice(0, 6);

  return (
    <>
      <section className="border-b border-slate-200 bg-gradient-to-br from-brand-50 to-white">
        <div className="container-page grid gap-10 py-20 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="badge bg-brand-600/10 text-brand-700">Curated · Secure · Limited catalog</p>
            <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">Better digital products, thoughtfully curated.</h1>
            <p className="mt-5 max-w-xl text-lg text-slate-600">
              Notes, templates, ebooks, planners and creative tools from vetted sellers. Every file is malware-scanned and admin-approved before it reaches the shelf.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link className="btn" href="/products">Browse the shelf</Link>
              <Link className="btn-ghost" href="/free">Free library</Link>
              <Link className="btn-ghost" href="/categories">Shop by category</Link>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {featuredCategories.map((category) => {
              const count = counts[category.id] ?? 0;
              return (
                <Link
                  key={category.id}
                  href={`/products?category=${category.id}`}
                  className="card flex h-28 flex-col justify-center gap-1 px-4 transition hover:border-brand-600 hover:shadow-sm"
                >
                  <span aria-hidden className="text-xl">{categoryIcon(category.slug)}</span>
                  <span className="text-sm font-semibold text-slate-700">{category.name}</span>
                  <span className="text-xs text-slate-500">{count} {count === 1 ? "product" : "products"}</span>
                </Link>
              );
            })}
            {featuredCategories.length === 0 && <p className="text-sm text-slate-500">Categories are being updated.</p>}
          </div>
        </div>
      </section>
      <section className="container-page py-16">
        <div className="mb-8 flex items-end justify-between">
          <div><h2 className="text-2xl font-bold">Featured products</h2><p className="text-sm text-slate-500">Fresh from the shelf</p></div>
          <Link className="text-sm font-semibold text-brand-600" href="/products">View all →</Link>
        </div>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((p) => <ProductCard key={String(p.id)} product={p} />)}
        </div>
        {products.length === 0 && <p className="text-slate-500">No approved products yet. New listings appear here as soon as they pass review.</p>}
      </section>
    </>
  );
}
