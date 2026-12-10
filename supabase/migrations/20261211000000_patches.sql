-- Noam Lapels: quote requests for uniform patches as well as pins.
-- Patch details reuse the existing columns: size, finish (woven / embroidered) and back (iron-on / Velcro / sew-on).
alter table public.quotes
  add column product text not null default 'pin' check (product in ('pin', 'patch'));
