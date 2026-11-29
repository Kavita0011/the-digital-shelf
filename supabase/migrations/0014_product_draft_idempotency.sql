-- Upload retries must not create copies of a product draft. The wizard sends
-- one stable key for the whole Details -> File -> Review flow. The database
-- makes that key unique per seller, so double clicks, refreshes and back/next
-- navigation all reuse the same draft row instead of inserting another one.

alter table public.products
  add column if not exists draft_key uuid;

create unique index if not exists products_seller_draft_key_uidx
  on public.products (seller_id, draft_key)
  where draft_key is not null;

comment on column public.products.draft_key is
  'Client-generated idempotency key for one seller draft upload flow.';

notify pgrst, 'reload schema';
