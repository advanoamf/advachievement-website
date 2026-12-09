-- Noam Lapels: customer accounts, quote requests, statuses and notifications (stage 2)

create extension if not exists pg_net with schema extensions;

-- ---------- Types ----------
create type public.quote_status as enum (
  'requested',          -- customer sent the request
  'quoted',             -- official quote + mockup ready, waiting for the customer
  'changes_requested',  -- customer asked for design or quote changes
  'approved',           -- customer approved, waiting for payment
  'paid',               -- payment received
  'in_production',
  'shipped',
  'delivered',
  'cancelled',
  'expired'
);

-- ---------- Admins (by email, filled by hand: never commit real addresses) ----------
create table public.admins (
  email text primary key check (email = lower(email))
);
alter table public.admins enable row level security;
-- No policies: only the database owner and security-definer functions read it.

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ---------- Quotes ----------
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status public.quote_status not null default 'requested',

  -- What the customer asked for
  region text not null check (region in ('eu', 'us', 'other')),
  currency text not null check (currency in ('EUR', 'USD')),
  quantity integer not null check (quantity between 20 and 100000),
  size text, enamel text, finish text, back text,
  design_mode text not null check (design_mode in ('upload', 'design')),
  description text check (char_length(description) <= 4000),
  artwork_path text,
  estimate_unit numeric(10, 2), estimate_total numeric(12, 2),

  -- Contact and delivery
  name text not null check (char_length(name) between 1 and 200),
  email text not null,
  organization text, phone text,
  address text not null, address2 text, city text not null, state text,
  postal_code text not null, country text not null,
  needed_by date,
  notes text check (char_length(notes) <= 4000),

  -- Official quote (admin only)
  quote_unit numeric(10, 2), quote_total numeric(12, 2), quote_valid_until date,
  mockup_path text, payment_url text,

  -- Fulfilment (admin only)
  carrier text, tracking_number text, tracking_url text,
  approved_at timestamptz, paid_at timestamptz, shipped_at timestamptz
);
create index quotes_user_idx on public.quotes (user_id, created_at desc);
create index quotes_status_idx on public.quotes (status, created_at desc);

alter table public.quotes enable row level security;

create policy "customers read their quotes" on public.quotes
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "customers create their quotes" on public.quotes
  for insert to authenticated with check (user_id = auth.uid());
-- No update/delete policies: every change goes through the functions below.

-- New requests: force the safe defaults whatever the browser sent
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
  if new.artwork_path is not null and new.artwork_path not like (auth.uid()::text || '/%') then
    raise exception 'Artwork must be uploaded to your own folder';
  end if;
  return new;
end $$;
create trigger quotes_before_insert before insert on public.quotes
  for each row execute function public.quotes_before_insert();

-- ---------- Timeline: status changes and messages ----------
create table public.quote_events (
  id bigint generated always as identity primary key,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  created_at timestamptz not null default now(),
  actor text not null check (actor in ('customer', 'admin', 'system')),
  status public.quote_status,
  message text check (char_length(message) <= 4000)
);
create index quote_events_quote_idx on public.quote_events (quote_id, created_at);
alter table public.quote_events enable row level security;

create policy "customers read their timeline" on public.quote_events
  for select to authenticated using (
    public.is_admin() or exists (select 1 from public.quotes q where q.id = quote_id and q.user_id = auth.uid())
  );
-- Events are only written by the functions below.

create or replace function public.quotes_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.quote_events (quote_id, actor, status, message)
  values (new.id, 'customer', 'requested', null);
  return new;
end $$;
create trigger quotes_after_insert after insert on public.quotes
  for each row execute function public.quotes_after_insert();

-- ---------- Customer actions ----------
create or replace function public.approve_quote(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Quote not found'; end if;
  if q.status <> 'quoted' then raise exception 'This quote is not waiting for approval'; end if;
  if q.quote_valid_until is not null and q.quote_valid_until < current_date then
    update public.quotes set status = 'expired', updated_at = now() where id = p_id;
    insert into public.quote_events (quote_id, actor, status, message)
      values (p_id, 'system', 'expired', 'The quote expired before it was approved.');
    return;
  end if;
  update public.quotes set status = 'approved', approved_at = now(), updated_at = now() where id = p_id;
  insert into public.quote_events (quote_id, actor, status) values (p_id, 'customer', 'approved');
end $$;

create or replace function public.request_changes(p_id uuid, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  if coalesce(trim(p_message), '') = '' then raise exception 'Please describe the changes you need'; end if;
  select * into q from public.quotes where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Quote not found'; end if;
  if q.status not in ('quoted', 'expired') then raise exception 'Changes can be requested once your quote is ready'; end if;
  update public.quotes set status = 'changes_requested', updated_at = now() where id = p_id;
  insert into public.quote_events (quote_id, actor, status, message) values (p_id, 'customer', 'changes_requested', trim(p_message));
end $$;

create or replace function public.cancel_quote(p_id uuid, p_message text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Quote not found'; end if;
  if q.status not in ('requested', 'quoted', 'changes_requested', 'expired') then
    raise exception 'This order can no longer be cancelled online. Please contact us.';
  end if;
  update public.quotes set status = 'cancelled', updated_at = now() where id = p_id;
  insert into public.quote_events (quote_id, actor, status, message) values (p_id, 'customer', 'cancelled', nullif(trim(p_message), ''));
end $$;

-- ---------- Admin action: update fields, change status, send a message ----------
create or replace function public.admin_update_quote(p_id uuid, p_patch jsonb, p_message text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
  new_status public.quote_status;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  select * into q from public.quotes where id = p_id for update;
  if not found then raise exception 'Quote not found'; end if;
  new_status := coalesce((p_patch ->> 'status')::public.quote_status, q.status);

  update public.quotes set
    quote_unit        = case when p_patch ? 'quote_unit' then nullif(p_patch ->> 'quote_unit', '')::numeric else quote_unit end,
    quote_total       = case when p_patch ? 'quote_total' then nullif(p_patch ->> 'quote_total', '')::numeric else quote_total end,
    quote_valid_until = case when p_patch ? 'quote_valid_until' then nullif(p_patch ->> 'quote_valid_until', '')::date else quote_valid_until end,
    mockup_path       = case when p_patch ? 'mockup_path' then nullif(p_patch ->> 'mockup_path', '') else mockup_path end,
    payment_url       = case when p_patch ? 'payment_url' then nullif(p_patch ->> 'payment_url', '') else payment_url end,
    carrier           = case when p_patch ? 'carrier' then nullif(p_patch ->> 'carrier', '') else carrier end,
    tracking_number   = case when p_patch ? 'tracking_number' then nullif(p_patch ->> 'tracking_number', '') else tracking_number end,
    tracking_url      = case when p_patch ? 'tracking_url' then nullif(p_patch ->> 'tracking_url', '') else tracking_url end,
    status            = new_status,
    paid_at           = case when new_status = 'paid' and q.status <> 'paid' then now() else paid_at end,
    shipped_at        = case when new_status = 'shipped' and q.status <> 'shipped' then now() else shipped_at end,
    updated_at        = now()
  where id = p_id;

  if new_status <> q.status or coalesce(trim(p_message), '') <> '' then
    insert into public.quote_events (quote_id, actor, status, message)
    values (p_id, 'admin', case when new_status <> q.status then new_status end, nullif(trim(p_message), ''));
  end if;
end $$;

-- Only signed-in users may call the actions (each function checks ownership or admin itself)
revoke execute on function public.approve_quote(uuid), public.request_changes(uuid, text),
  public.cancel_quote(uuid, text), public.admin_update_quote(uuid, jsonb, text) from public, anon;
grant execute on function public.approve_quote(uuid), public.request_changes(uuid, text),
  public.cancel_quote(uuid, text), public.admin_update_quote(uuid, jsonb, text), public.is_admin() to authenticated;

-- ---------- Email notifications: every timeline event is posted to the site's notify function ----------
-- The URL and shared secret live in Supabase Vault (names: notify_url, notify_secret), never in this file.
create or replace function public.quote_events_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_url text; v_secret text; v_quote jsonb;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'notify_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'notify_secret';
  if v_url is null or v_secret is null then return new; end if;
  select to_jsonb(q) into v_quote from public.quotes q where q.id = new.quote_id;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('event', to_jsonb(new), 'quote', v_quote),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
    timeout_milliseconds := 5000
  );
  return new;
end $$;
create trigger quote_events_notify after insert on public.quote_events
  for each row execute function public.quote_events_notify();

-- ---------- File storage ----------
-- artwork/<user id>/<file>   uploaded by the customer
-- mockups/<quote id>/<file>  uploaded by the admin, readable by the quote's customer
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('artwork', 'artwork', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg', 'image/svg+xml',
     'application/postscript', 'application/illustrator', 'application/octet-stream']),
  ('mockups', 'mockups', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy "customers upload own artwork" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'artwork' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "customers and admin read artwork" on storage.objects
  for select to authenticated
  using (bucket_id = 'artwork' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

create policy "admin uploads mockups" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'mockups' and public.is_admin());

create policy "admin replaces mockups" on storage.objects
  for update to authenticated
  using (bucket_id = 'mockups' and public.is_admin());

create policy "customers and admin read mockups" on storage.objects
  for select to authenticated
  using (bucket_id = 'mockups' and (public.is_admin() or exists (
    select 1 from public.quotes q
    -- storage.objects.name must be qualified: quotes also has a "name" column
    where q.id::text = (storage.foldername(storage.objects.name))[1] and q.user_id = auth.uid())));
