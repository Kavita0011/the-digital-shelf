import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("product checkout is credit-only, with no Stripe or card path", () => {
  const source = read("src/app/api/checkout/route.ts");

  assert.match(source, /Product checkout is credit-only/);
  assert.doesNotMatch(source, /getStripe|stripe\.checkout|checkout\.sessions\.create/);
  assert.doesNotMatch(source, /getOrCreateStripeCustomer/);
  assert.match(source, /card_amount: 0/);
  assert.match(source, /payment_method: "credits"/);
  assert.match(source, /wallet\.balance < totalCredits/);
  assert.match(source, /HttpError\(\s*402/);
  assert.match(source, /redeem_credits/);
  assert.match(source, /redirectUrl: "\/buyer\/purchases\?status=credits"/);
  assert.doesNotMatch(source, /NEXT_PUBLIC_APP_URL/);
});

test("seller form and buyer pages display prices in credits", () => {
  const wizard = read("src/components/upload-wizard.tsx");
  const sellerProducts = read("src/app/seller/products/page.tsx");
  const productCard = read("src/components/product-card.tsx");
  const productDetail = read("src/app/products/[slug]/page.tsx");
  const cart = read("src/app/cart/page.tsx");

  assert.match(wizard, /Price \(credits\)/);
  assert.match(wizard, /1 credit = \$0\.01/);
  assert.match(wizard, /Math\.max\(0, Math\.round\(Number\(fd\.get\("price"\)\)\)\)/);
  assert.doesNotMatch(wizard, /Number\(fd\.get\("price"\)\) \* 100/);
  assert.match(sellerProducts, /\{Number\(p\.price\)\} credits/);
  assert.match(productCard, /price === 0 \? "Free" : `\$\{price\} credits`/);
  assert.match(productDetail, /Number\(product\.price\) === 0 \? "Free"/);
  assert.match(cart, /total === 0 \? "Total: Free" : `Total: \$\{total\} credits`/);
  assert.match(cart, /CheckoutButton productIds=\{productIds\} free=\{total === 0\}/);
});

test("cart is visible in desktop, mobile, buyer navigation and the dashboard", () => {
  const layout = read("src/app/layout.tsx");
  const mobile = read("src/components/mobile-nav.tsx");
  const dashboardNav = read("src/components/dashboard-nav.tsx");
  const dashboard = read("src/app/buyer/dashboard/page.tsx");

  for (const source of [layout, mobile]) {
    assert.ok(source.includes('{ href: "/cart", label: "Cart" }'));
  }
  assert.ok(dashboardNav.includes('["/cart", "Cart"]'));
  assert.match(dashboard, /aria-label="Cart preview"/);
  assert.match(dashboard, /href="\/cart"/);
  assert.match(dashboard, /cartRows\.slice\(0, 4\)/);
});

test("product detail is a clean showcase with a hero, purchase panel and tidy sections", () => {
  const detail = read("src/app/products/[slug]/page.tsx");

  assert.match(detail, /aria-label="Breadcrumb"/);
  assert.match(detail, /lg:sticky lg:top-24 lg:self-start/);
  assert.match(detail, /aspect-\[4\/3\] overflow-hidden rounded-2xl/);
  assert.match(detail, /flex flex-wrap items-end justify-between gap-3/);
  assert.match(detail, /About this product/);
  assert.match(detail, /At a glance/);
  assert.match(detail, /Sold by a vetted seller/);
});

test("buy and cart actions align in one responsive grid", () => {
  const detail = read("src/app/products/[slug]/page.tsx");
  const buy = read("src/components/buy-button.tsx");
  const cartControls = read("src/components/cart-controls.tsx");

  assert.match(detail, /mt-5 grid grid-cols-1 items-start gap-3 sm:grid-cols-2/);
  assert.match(buy, /<div className="w-full">/);
  assert.match(buy, /className="btn h-10 w-full"/);
  assert.doesNotMatch(buy, /className="mt-8"/);
  assert.match(cartControls, /<div className="w-full space-y-2">/);
  assert.match(cartControls, /className="btn-ghost h-10 w-full"/);
  assert.doesNotMatch(cartControls, /className="mt-3 space-y-2"/);
});
