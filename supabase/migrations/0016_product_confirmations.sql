-- Seller confirmations must be recorded as product data, not silently assumed
-- by the API. Existing rows are left false because there is no trustworthy
-- evidence of which boxes were actually checked when they were created.

alter table public.products
  add column if not exists copyright_confirmed boolean not null default false,
  add column if not exists safety_policy_confirmed boolean not null default false;

comment on column public.products.copyright_confirmed is
  'Seller confirmed they own the copyright or have permission to sell this product.';

comment on column public.products.safety_policy_confirmed is
  'Seller accepted the upload safety policy for this product.';

notify pgrst, 'reload schema';
