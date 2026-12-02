// revenuecat-webhook — RevenueCat calls this on every billing event
// (purchase, renewal, cancellation, expiry, refund, transfer, …).
//
// Deploy WITHOUT Supabase JWT verification, because RevenueCat can't send a
// Supabase token:
//   supabase functions deploy revenuecat-webhook --no-verify-jwt
// Instead every request must carry the shared secret set in
// RevenueCat → Integrations → Webhooks → Authorization header.
//
// Each event is logged to subscription_events (once per event id), then the
// affected users' plans are re-read from RevenueCat's API and saved. A non-2xx
// response makes RevenueCat retry, so we only return 200 once that worked.
//
// Env: REVENUECAT_WEBHOOK_AUTH, REVENUECAT_SECRET_API_KEY,
//      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase).

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { affectedUserIds, isAuthorizedWebhook, type RcWebhookEvent } from '../_shared/subscriptionTier.ts';
import { RevenueCatNotConfigured, syncUserSubscription } from '../_shared/revenuecat.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  if (!isAuthorizedWebhook(req.headers.get('Authorization'), Deno.env.get('REVENUECAT_WEBHOOK_AUTH'))) {
    return json({ error: 'Unauthorized' }, 401);
  }

  let event: RcWebhookEvent;
  try {
    const body = (await req.json()) as { event?: RcWebhookEvent };
    if (!body.event?.id || !body.event.type) return json({ error: 'Missing event' }, 400);
    event = body.event;
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // Only ids that belong to real MyKonnect accounts.
  const candidates = affectedUserIds(event);
  let userIds: string[] = [];
  if (candidates.length > 0) {
    const { data, error } = await admin.from('profiles').select('id').in('id', candidates);
    if (error) {
      console.error('[revenuecat-webhook] profile lookup failed:', error.message);
      return json({ error: 'Lookup failed' }, 500);
    }
    userIds = (data ?? []).map((r: { id: string }) => r.id);
  }

  // Audit log. A repeat delivery of the same event id is ignored.
  const primaryUser = userIds.includes(String(event.app_user_id ?? '').toLowerCase())
    ? String(event.app_user_id).toLowerCase()
    : userIds[0] ?? null;
  const { error: logErr } = await admin.from('subscription_events').upsert(
    {
      id: event.id,
      type: event.type,
      app_user_id: event.app_user_id ?? null,
      user_id: primaryUser,
      product_id: event.product_id ?? null,
      environment: event.environment ?? null,
      event_at: event.event_timestamp_ms ? new Date(event.event_timestamp_ms).toISOString() : null,
      payload: event,
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (logErr) console.warn('[revenuecat-webhook] event log failed:', logErr.message);

  // RevenueCat's "Send test event" button.
  if (event.type === 'TEST') return json({ ok: true, test: true });

  try {
    for (const userId of userIds) {
      await syncUserSubscription(admin, userId);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[revenuecat-webhook] sync failed:', message);
    // 500 → RevenueCat retries later.
    return json({ error: err instanceof RevenueCatNotConfigured ? 'Not configured' : 'Sync failed' }, 500);
  }

  return json({ ok: true, synced: userIds.length });
});
