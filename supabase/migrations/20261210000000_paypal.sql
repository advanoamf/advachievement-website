-- Noam Lapels: embedded PayPal payment (stage 3)
-- The site's "paypal" Netlify function creates and captures the PayPal order. It calls the
-- functions below with the signed-in customer's token AND the server secret (Vault: notify_secret),
-- so neither a browser alone nor the server alone can mark a quote as paid.

alter table public.quotes
  add column payment_method text check (payment_method in ('paypal', 'manual')),
  add column paypal_order_id text,
  add column paypal_capture_id text unique,
  add column paid_amount numeric(10, 2);

-- New requests can never arrive with payment data
create or replace function public.quotes_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.user_id := auth.uid();
  new.email := lower(coalesce(auth.jwt() ->> 'email', new.email));
  new.status := 'requested';
  new.created_at := now(); new.updated_at := now();
  new.quote_unit := null; new.quote_total := null; new.quote_valid_until := null;
  new.mockup_path := null; new.payment_url := null;
  new.carrier := null; new.tracking_number := null; new.tracking_url := null;
  new.approved_at := null; new.paid_at := null; new.shipped_at := null;
  new.payment_method := null; new.paypal_order_id := null; new.paypal_capture_id := null; new.paid_amount := null;
  if new.artwork_path is not null and new.artwork_path not like (auth.uid()::text || '/%') then
    raise exception 'Artwork must be uploaded to your own folder';
  end if;
  return new;
end $$;

-- Server secret check (the same Vault secret the notification trigger uses)
create or replace function public.payment_secret_ok(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_secret is not null and length(p_secret) >= 32
     and p_secret = (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret');
$$;
revoke execute on function public.payment_secret_ok(text) from public, anon, authenticated;

-- 1) Read what to charge: only the signed-in owner's approved quote, only with the server secret
create or replace function public.payment_quote(p_id uuid, p_secret text)
returns table (id uuid, ref text, status public.quote_status, quantity int, currency text,
               quote_total numeric, paypal_order_id text, paypal_capture_id text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.payment_secret_ok(p_secret) then raise exception 'Not allowed'; end if;
  return query
    select q.id, q.ref, q.status, q.quantity, q.currency, q.quote_total, q.paypal_order_id, q.paypal_capture_id
    from public.quotes q where q.id = p_id and q.user_id = auth.uid();
  if not found then raise exception 'Quote not found'; end if;
end $$;

-- 2) Remember the PayPal order created for this quote
create or replace function public.payment_set_order(p_id uuid, p_order_id text, p_secret text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.payment_secret_ok(p_secret) then raise exception 'Not allowed'; end if;
  update public.quotes set paypal_order_id = p_order_id, updated_at = now()
  where id = p_id and user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'This quote is not waiting for payment'; end if;
end $$;

-- 3) Record a completed capture: amount and currency must match the official quote exactly
create or replace function public.payment_record(p_id uuid, p_order_id text, p_capture_id text,
                                                 p_amount numeric, p_currency text, p_secret text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  if not public.payment_secret_ok(p_secret) then raise exception 'Not allowed'; end if;
  select * into q from public.quotes where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Quote not found'; end if;
  if q.paypal_capture_id = p_capture_id then return 'already_recorded'; end if;
  if q.status <> 'approved' then raise exception 'This quote is not waiting for payment'; end if;
  if q.paypal_order_id is distinct from p_order_id then raise exception 'Payment does not belong to this quote'; end if;
  if p_amount <> q.quote_total or upper(p_currency) <> q.currency then
    raise exception 'Paid amount % % does not match the quote % %', p_amount, p_currency, q.quote_total, q.currency;
  end if;

  update public.quotes set status = 'paid', paid_at = now(), updated_at = now(),
    payment_method = 'paypal', paypal_capture_id = p_capture_id, paid_amount = p_amount
  where id = p_id;
  insert into public.quote_events (quote_id, actor, status, message)
  values (p_id, 'system', 'paid', 'Paid by PayPal (' || p_capture_id || ')');
  return 'recorded';
end $$;

revoke execute on function public.payment_quote(uuid, text), public.payment_set_order(uuid, text, text),
  public.payment_record(uuid, text, text, numeric, text, text) from public, anon;
grant execute on function public.payment_quote(uuid, text), public.payment_set_order(uuid, text, text),
  public.payment_record(uuid, text, text, numeric, text, text) to authenticated;

-- Admin "Mark as paid" (bank transfer etc.) records the method too
create or replace function public.quotes_payment_method()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'paid' and old.status <> 'paid' and new.payment_method is null then
    new.payment_method := 'manual';
    new.paid_amount := coalesce(new.paid_amount, new.quote_total);
  end if;
  return new;
end $$;
create trigger quotes_payment_method before update on public.quotes
  for each row execute function public.quotes_payment_method();
