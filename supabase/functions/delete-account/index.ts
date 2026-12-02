// delete-account — permanently deletes the calling user.
//
// The caller is identified from their JWT only (no user id in the body), so a
// user can only ever delete themselves. Deleting from auth.users cascades to
// public.profiles and every table that references it (see
// migrations/20261201_account_deletion.sql). Avatar files are removed
// best-effort first, since storage objects are not covered by the cascade.
//
// Env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (all set by
// Supabase automatically).

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) return json({ error: 'Not signed in' }, 401);

    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(authHeader.slice('Bearer '.length));
    if (userErr || !userData.user) return json({ error: 'Not signed in' }, 401);
    const userId = userData.user.id;

    const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // Best-effort: remove the user's avatar folder (avatars/<userId>/...).
    const { data: files } = await admin.storage.from('avatars').list(userId);
    if (files && files.length > 0) {
      const { error: rmErr } = await admin.storage
        .from('avatars')
        .remove(files.map((f) => `${userId}/${f.name}`));
      if (rmErr) console.warn('[delete-account] avatar cleanup failed:', rmErr.message);
    }

    const { error: delErr } = await admin.auth.admin.deleteUser(userId);
    if (delErr) {
      console.error('[delete-account] deleteUser failed:', delErr.message);
      return json({ error: 'Could not delete account. Please contact support.' }, 500);
    }

    return json({ deleted: true });
  } catch (err) {
    console.error('[delete-account]', err instanceof Error ? err.message : err);
    return json({ error: 'Could not delete account. Please contact support.' }, 500);
  }
});
