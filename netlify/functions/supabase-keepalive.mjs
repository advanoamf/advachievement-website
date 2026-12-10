// Daily ping so the free Supabase project isn't paused for inactivity
// (free projects pause after about a week without requests).
// Uses the public publishable key, the same one the browser uses: with row-level
// security a signed-out request reads nothing, but it still counts as activity.
const SUPABASE_URL = "https://obtrxwpjyoycctkgpkei.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_IquucTwO0G8TnCzIo06HNQ_ekpSmkkZ";

export default async () => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/quotes?select=id&limit=1`, {
    headers: { apikey: PUBLISHABLE_KEY }
  });
  const msg = `supabase keepalive: HTTP ${res.status}`;
  console.log(msg);
  return new Response(msg, { status: res.ok ? 200 : 502 });
};

export const config = { schedule: "@daily" };
