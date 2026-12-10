-- Local development only (supabase db reset). Production admins and secrets are set by hand.
insert into public.admins (email) values ('admin@example.test');

-- The local notify harness (scripts/notify-dev.mjs) listens on the host
select vault.create_secret('http://host.containers.internal:8899/.netlify/functions/notify', 'notify_url');
select vault.create_secret('local-dev-secret-not-for-production-0001', 'notify_secret');
