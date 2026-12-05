import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

test("the free library lists approved zero-price products and is discoverable", () => {
  const page = read("src/app/free/page.tsx");
  const layout = read("src/app/layout.tsx");
  const mobile = read("src/components/mobile-nav.tsx");
  const home = read("src/app/page.tsx");

  assert.match(page, /\.eq\("status", "approved"\)/);
  assert.match(page, /\.eq\("price", 0\)/);
  assert.match(page, /No payment required/);
  assert.match(page, /ProductCard/);
  assert.ok(layout.includes('{ href: "/free", label: "Free" }'));
  assert.ok(mobile.includes('{ href: "/free", label: "Free library" }'));
  assert.match(home, /href="\/free"/);
});

test("free products never ask the buyer to pay with credits", () => {
  const productDetail = read("src/app/products/[slug]/page.tsx");
  const buy = read("src/components/buy-button.tsx");
  const checkout = read("src/components/checkout-button.tsx");
  const cart = read("src/app/cart/page.tsx");

  assert.match(productDetail, /<BuyButton productId=\{product\.id\} free=\{Number\(product\.price\) === 0\}/);
  assert.match(productDetail, /No payment required/);
  assert.match(buy, /free \? "Get for free" : "Buy with credits"/);
  assert.match(checkout, /free \? "Get for free" : "Pay with credits"/);
  assert.match(cart, /No credits needed for this order/);
});
