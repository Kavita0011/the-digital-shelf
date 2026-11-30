-- Refund/support policy is seller listing data, not a moderation decision.
-- Persist it in its own column so editing a product does not erase it or force
-- the seller to retype it. Older drafts stored it in rejection_reason with a
-- fixed prefix; migrate those values once and leave them intact for history.

alter table public.products
  add column if not exists refund_policy text;

comment on column public.products.refund_policy is
  'Seller refund/support policy shown again when the product is edited.';

update public.products
   set refund_policy = substring(rejection_reason from length('Refund/support policy: ') + 1)
 where (refund_policy is null or btrim(refund_policy) = '')
   and rejection_reason like 'Refund/support policy: %';

notify pgrst, 'reload schema';
