-- Keep only important notifications and add archive support.
--
-- Earlier triggers notified users about routine self-service actions and
-- duplicated the same event from several tables. This migration replaces those
-- trigger functions with a smaller allowlist: purchases and payouts, money and
-- payment outcomes, moderation decisions, account/security changes, and staff
-- alerts that need action.

alter table public.notifications
  add column if not exists archived_at timestamptz;

create index if not exists notifications_active_created_idx
  on public.notifications (user_id, created_at desc)
  where archived_at is null;

create index if not exists notifications_active_unread_idx_v2
  on public.notifications (user_id, created_at desc)
  where archived_at is null and read_at is null;

create index if not exists notifications_archived_created_idx
  on public.notifications (user_id, created_at desc)
  where archived_at is not null;

-- Remove historical rows that the old triggers produced but the new rules no
-- longer create. Important outcomes are deliberately preserved.
delete from public.notifications
where title in (
  'Payment received',
  'Report submitted',
  'New seller shop',
  'Product submitted for review',
  'Refund recorded',
  'Admin activity'
)
   or body like '%Product purchase with credits%'
   or body like '%Credit redemption at checkout%';

-- Guard every notification against orphaned targets: a deleted user must never
-- cause the source transaction to fail.
create or replace function public.notify_user(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text,
  p_link text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_user_id is null or not exists (select 1 from public.users where id = p_user_id) then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (p_user_id, p_type, p_title, p_body, p_link);
end;
$$;

create or replace function public.notify_staff(
  p_type text,
  p_title text,
  p_body text,
  p_link text,
  p_exclude_user_id uuid default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  staff_row record;
begin
  for staff_row in
    select id from public.users
    where role in ('admin', 'super_admin')
      and status = 'active'
      and (p_exclude_user_id is null or id <> p_exclude_user_id)
  loop
    perform public.notify_user(staff_row.id, p_type, p_title, p_body, p_link);
  end loop;
end;
$$;

revoke all on function public.notify_staff(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.notify_staff(text, text, text, text, uuid) to service_role;

-- Drop every old notification trigger before recreating the important ones.
drop trigger if exists credit_transaction_notification on public.credit_transactions;
drop trigger if exists product_status_notification on public.products;
drop trigger if exists order_paid_notification on public.orders;
drop trigger if exists report_created_notification on public.product_reports;
drop trigger if exists report_status_notification on public.product_reports;
drop trigger if exists seller_created_notification on public.seller_profiles;
drop trigger if exists seller_status_notification on public.seller_profiles;
drop trigger if exists account_change_notification on public.users;
drop trigger if exists payment_notification on public.payments;
drop trigger if exists refund_notification on public.refunds;
drop trigger if exists dispute_notification on public.disputes;
drop trigger if exists admin_activity_notification on public.audit_logs;

-- Credits: wallet changes are important, except checkout spends, which already
-- produce a purchase notification.
create or replace function public.notify_credit_transaction() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.status <> 'completed'
     or NEW.transaction_type in ('spend', 'expiry') then
    return null;
  end if;

  perform public.notify_user(
    NEW.user_id,
    'credit',
    case when NEW.amount >= 0 then 'Credits added' else 'Credits deducted' end,
    format('%s credits · %s', abs(NEW.amount), left(coalesce(NEW.reason, 'Wallet updated'), 48)),
    '/buyer/credit-history'
  );
  return null;
end;
$$;

create trigger credit_transaction_notification
  after insert on public.credit_transactions
  for each row execute function public.notify_credit_transaction();

-- Products: sellers hear about outcomes; staff hear about new submissions that
-- need review. Submitting a product does not notify the seller who submitted it.
create or replace function public.notify_product_status() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seller_user_id uuid;
  notification_title text;
  notification_body text;
begin
  if NEW.status is not distinct from OLD.status then
    return null;
  end if;

  notification_title := case NEW.status
    when 'approved' then 'Product approved'
    when 'rejected' then 'Product needs changes'
    when 'hidden' then 'Product hidden'
    when 'removed' then 'Product removed'
    else null
  end;

  if notification_title is not null then
    select user_id into seller_user_id from public.seller_profiles where id = NEW.seller_id;
    notification_body := left(coalesce(NEW.title, 'Your product'), 60);
    if NEW.status = 'rejected' and NEW.rejection_reason is not null then
      notification_body := notification_body || ' · ' || left(NEW.rejection_reason, 60);
    end if;
    perform public.notify_user(
      seller_user_id, 'product', notification_title, notification_body, '/seller/products'
    );
  end if;

  if NEW.status = 'pending_review' then
    perform public.notify_staff(
      'product', 'Product needs review', left(coalesce(NEW.title, ''), 60),
      '/admin/products', null
    );
  end if;
  return null;
end;
$$;

create trigger product_status_notification
  after update of status on public.products
  for each row execute function public.notify_product_status();

-- Orders: a paid order is a purchase for the buyer and earnings for the seller.
create or replace function public.notify_order_paid() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  seller_user_id uuid;
  short_order_number text;
begin
  if NEW.payment_status <> 'paid'
     or OLD.payment_status is not distinct from NEW.payment_status then
    return null;
  end if;

  short_order_number := left(NEW.order_number, 16);
  perform public.notify_user(
    NEW.buyer_id,
    'order',
    'Purchase complete',
    'Order ' || short_order_number || ' is ready in your downloads.',
    '/buyer/purchases'
  );

  select user_id into seller_user_id from public.seller_profiles where id = NEW.seller_id;
  perform public.notify_user(
    seller_user_id,
    'payment',
    'New sale',
    short_order_number || ' · ' || NEW.seller_earnings || ' credits',
    '/seller/sales'
  );
  return null;
end;
$$;

create trigger order_paid_notification
  after update of payment_status on public.orders
  for each row execute function public.notify_order_paid();

-- Reports: staff get actionable reports; reporters only hear about outcomes.
create or replace function public.notify_report_created() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.notify_staff(
    'report',
    'New product report',
    left(NEW.reason || ': ' || NEW.details, 80),
    '/admin/reports',
    null
  );
  return null;
end;
$$;

create trigger report_created_notification
  after insert on public.product_reports
  for each row execute function public.notify_report_created();

create or replace function public.notify_report_status() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.status is not distinct from OLD.status
     or NEW.status not in ('resolved', 'dismissed') then
    return null;
  end if;

  perform public.notify_user(
    NEW.reporter_id,
    'report',
    case when NEW.status = 'resolved' then 'Report resolved' else 'Report dismissed' end,
    'Your report was ' || NEW.status || '.',
    '/buyer/purchases'
  );
  return null;
end;
$$;

create trigger report_status_notification
  after update of status on public.product_reports
  for each row execute function public.notify_report_status();

-- Seller verification and payout changes affect access or money.
create or replace function public.notify_seller_status() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.verification_status is not distinct from OLD.verification_status
     and NEW.payout_status is not distinct from OLD.payout_status then
    return null;
  end if;

  perform public.notify_user(
    NEW.user_id,
    'seller',
    'Shop status changed',
    format('%s · %s', NEW.verification_status, NEW.payout_status),
    '/seller/settings'
  );
  return null;
end;
$$;

create trigger seller_status_notification
  after update of verification_status, payout_status on public.seller_profiles
  for each row execute function public.notify_seller_status();

-- Account status and role changes are security-relevant.
create or replace function public.notify_account_change() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.status is not distinct from OLD.status
     and NEW.role is not distinct from OLD.role then
    return null;
  end if;

  perform public.notify_user(
    NEW.id,
    'account',
    'Account updated',
    format('%s · %s', NEW.status, NEW.role),
    '/buyer/settings'
  );
  return null;
end;
$$;

create trigger account_change_notification
  after update of status, role on public.users
  for each row execute function public.notify_account_change();

-- Payments: only failure and dispute outcomes need a fresh alert. Successes are
-- covered by the resulting purchase or credit notification, and refunds by the
-- refund trigger below.
create or replace function public.notify_payment_change() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.status not in ('failed', 'partially_refunded', 'disputed')
     or (TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status) then
    return null;
  end if;

  perform public.notify_user(
    NEW.user_id,
    'payment',
    case NEW.status
      when 'failed' then 'Payment failed'
      when 'partially_refunded' then 'Partial refund'
      else 'Payment disputed'
    end,
    format('%s %s', upper(NEW.currency), NEW.amount),
    case when NEW.order_id is null then '/buyer/credit-history' else '/buyer/purchases' end
  );
  return null;
end;
$$;

create trigger payment_notification
  after insert or update of status on public.payments
  for each row execute function public.notify_payment_change();

-- Refunds: the buyer hears about the outcome; staff already see the admin audit.
create or replace function public.notify_refund_change() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_buyer_id uuid;
begin
  if NEW.status not in ('succeeded', 'failed')
     or (TG_OP = 'UPDATE' and NEW.status is not distinct from OLD.status) then
    return null;
  end if;

  select buyer_id into v_buyer_id from public.orders where id = NEW.order_id;
  perform public.notify_user(
    v_buyer_id,
    'payment',
    case when NEW.status = 'succeeded' then 'Refund processed' else 'Refund failed' end,
    format('%s credits · %s', NEW.amount, left(coalesce(NEW.reason, 'Refund'), 40)),
    '/buyer/purchases'
  );
  return null;
end;
$$;

create trigger refund_notification
  after insert or update of status on public.refunds
  for each row execute function public.notify_refund_change();

-- Disputes need immediate buyer and staff attention.
create or replace function public.notify_dispute_created() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_buyer_id uuid;
  v_reason text;
begin
  select buyer_id into v_buyer_id from public.orders where id = NEW.order_id;
  v_reason := left(coalesce(NEW.reason, 'A payment dispute was opened.'), 60);

  perform public.notify_user(
    v_buyer_id, 'payment', 'Payment disputed', v_reason, '/buyer/purchases'
  );
  perform public.notify_staff(
    'payment', 'Payment dispute opened', v_reason, '/admin/refunds', null
  );
  return null;
end;
$$;

create trigger dispute_notification
  after insert on public.disputes
  for each row execute function public.notify_dispute_created();

-- Staff alerts are limited to sensitive admin actions that need awareness.
-- Routine product, report, upload and authentication activity stays in the
-- audit log without becoming a bell notification.
create or replace function public.notify_admin_activity() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link text;
  v_body text;
begin
  if NEW.actor_role not in ('admin', 'super_admin')
     or NEW.action not in (
       'admin.impersonate_start', 'admin.impersonate_stop',
       'credits.grant', 'credits.deduct', 'credits.freeze', 'credits.reverse',
       'user.suspended', 'user.banned', 'user.activated', 'user.role_changed',
       'user.permissions_revoked', 'refund.created', 'settings.changed'
     ) then
    return null;
  end if;

  v_link := case
    when NEW.action in ('user.suspended', 'user.banned', 'user.activated',
                        'user.role_changed', 'user.permissions_revoked',
                        'credits.grant', 'credits.deduct', 'credits.freeze', 'credits.reverse')
      then '/admin/users'
    when NEW.action = 'refund.created' then '/admin/refunds'
    when NEW.action = 'settings.changed' then '/admin/settings'
    else '/admin/audit-logs'
  end;
  v_body := NEW.action || case
    when NEW.target_type is not null and NEW.target_id is not null
      then ' · ' || NEW.target_type || ' ' || left(NEW.target_id, 8)
    else ''
  end;

  perform public.notify_staff('system', 'Admin security alert', v_body, v_link, NEW.actor_id);

  if NEW.action = 'user.permissions_revoked'
     and NEW.target_type = 'user'
     and NEW.target_id is not null then
    begin
      perform public.notify_user(
        NEW.target_id::uuid,
        'account',
        'Account permissions updated',
        'An administrator changed what your account can access.',
        '/buyer/settings'
      );
    exception when invalid_text_representation then
      null;
    end;
  end if;
  return null;
end;
$$;

create trigger admin_activity_notification
  after insert on public.audit_logs
  for each row execute function public.notify_admin_activity();

notify pgrst, 'reload schema';
