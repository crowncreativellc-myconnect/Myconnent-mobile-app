// sync-subscription — the app calls this right after a purchase or restore so
// Premium shows up immediately instead of waiting for the webhook.
//
// The caller is identified from their JWT only, so a user can only refresh
// their own plan, and the plan itself always comes from RevenueCat's API,
// never from the request.
//
// Env: REVENUECAT_SECRET_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY,
//      SUPABASE_SERVICE_ROLE_KEY.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { RevenueCatNotConfigured, syncUserSubscription } from '../_shared/revenuecat.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Not signed in' }, 401);

  const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser(authHeader.slice('Bearer '.length));
  if (userErr || !userData.user) return json({ error: 'Not signed in' }, 401);

  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  try {
    const state = await syncUserSubscription(admin, userData.user.id);
    if (!state) return json({ error: 'Profile not found' }, 404);
    return json({ tier: state.tier, expires_at: state.expiresAt });
  } catch (err) {
    if (err instanceof RevenueCatNotConfigured) return json({ error: 'Subscriptions are not set up yet' }, 503);
    console.error('[sync-subscription]', err instanceof Error ? err.message : err);
    return json({ error: 'Could not refresh your subscription' }, 500);
  }
});
