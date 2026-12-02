// push-dispatch — delivers one row of public.notifications to the user's
// devices via the Expo push service.
//
// Called only by the database (notify_user → pg_net) with the notification
// id and a shared secret. Deploy without Supabase JWT verification:
//   supabase functions deploy push-dispatch --no-verify-jwt
// The request carries no message content, so even a caller who somehow had
// the secret could only re-trigger delivery of an existing, still-pending
// notification, never send their own text.
//
// Env: PUSH_DISPATCH_SECRET (same value as Vault "push_dispatch_secret"),
//      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { isAuthorizedWebhook } from '../_shared/subscriptionTier.ts';
import { buildExpoMessages, deadTokensFromTickets, type ExpoTicket } from '../_shared/push.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!isAuthorizedWebhook(req.headers.get('x-push-secret'), Deno.env.get('PUSH_DISPATCH_SECRET'))) {
    return json({ error: 'Unauthorized' }, 401);
  }

  let notificationId: string;
  try {
    const body = (await req.json()) as { notification_id?: unknown };
    if (typeof body.notification_id !== 'string') return json({ error: 'Missing notification_id' }, 400);
    notificationId = body.notification_id;
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

  // Claim it, so a retry or duplicate call can't send it twice.
  const { data: claimed, error: claimErr } = await admin
    .from('notifications')
    .update({ push_status: 'sending' })
    .eq('id', notificationId)
    .eq('push_status', 'pending')
    .select('id, user_id, title, body, data')
    .maybeSingle();
  if (claimErr) return json({ error: claimErr.message }, 500);
  if (!claimed) return json({ ok: true, skipped: 'not pending' });

  const setStatus = (push_status: string) =>
    admin
      .from('notifications')
      .update({ push_status, push_sent_at: push_status === 'sent' ? new Date().toISOString() : null })
      .eq('id', notificationId);

  const { data: tokenRows, error: tokErr } = await admin
    .from('push_tokens')
    .select('token')
    .eq('user_id', claimed.user_id);
  if (tokErr) {
    await setStatus('failed');
    return json({ error: tokErr.message }, 500);
  }
  const tokens = (tokenRows ?? []).map((r: { token: string }) => r.token);
  if (tokens.length === 0) {
    await setStatus('no_device');
    return json({ ok: true, skipped: 'no device' });
  }

  const messages = buildExpoMessages(tokens, {
    id: claimed.id,
    title: claimed.title,
    body: claimed.body,
    data: (claimed.data ?? {}) as Record<string, unknown>,
  });

  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(messages),
    });
    if (!res.ok) throw new Error(`Expo push ${res.status}: ${await res.text()}`);
    const result = (await res.json()) as { data?: ExpoTicket[] };
    const tickets = result.data ?? [];

    const dead = deadTokensFromTickets(messages.map((m) => m.to), tickets);
    if (dead.length > 0) await admin.from('push_tokens').delete().in('token', dead);

    const anyOk = tickets.some((t) => t.status === 'ok');
    await setStatus(anyOk ? 'sent' : 'failed');
    return json({ ok: anyOk, devices: tokens.length, removed: dead.length });
  } catch (err) {
    console.error('[push-dispatch]', err instanceof Error ? err.message : err);
    await setStatus('failed');
    return json({ error: 'Push failed' }, 502);
  }
});
