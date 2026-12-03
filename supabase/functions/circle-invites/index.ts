// supabase/functions/circle-invites/index.ts
// Deploy with: supabase functions deploy circle-invites
//
// Sends Circle of Trust invite and nudge emails through Resend. This is the
// ONLY code path that emails an invitee, and it only runs when the user taps
// "Send N invites" or "Nudge" in the app.
//
// Body:
//   { action: 'send',  invite_ids: string[], message: string, link_base?: string }
//   { action: 'nudge', invite_id: string, link_base?: string }
//
// Secrets (supabase secrets set …):
//   RESEND_API_KEY      required
//   INVITE_FROM_EMAIL   optional, e.g. "MyKonnect <invites@yourdomain.com>".
//                       Defaults to Resend's sandbox sender, which can only
//                       deliver to the email on your Resend account.
//   INVITE_LINK_BASE    optional, e.g. "https://yourdomain.com/invite".
//                       When unset, the app's own link base (exp:// in Expo Go,
//                       myconnect:// in builds) is used.
//
// Limits mirror src/lib/circleInvites.ts and the SQL in
// 20261118_circle_invites.sql (claim_circle_nudge).

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const LINK_PLACEHOLDER = '[invite link]';
const MAX_MESSAGE_LENGTH = 600;
const MAX_PER_REQUEST = 20;
const MAX_EMAILS_PER_DAY = 50;
const ALLOWED_CLIENT_LINK_BASE = /^(exps?|myconnect):\/\/[^\s]+$/i;

interface InviteRow {
  id: string;
  inviter_id: string;
  invitee_name: string;
  invitee_email: string | null;
  invitee_phone?: string | null;
  channel?: 'email' | 'sms';
  token: string;
  status: string;
  invited_at: string | null;
  nudge_count: number;
  last_nudged_at: string | null;
}

type RequestBody =
  | { action: 'send'; invite_ids: string[]; message: string; link_base?: string }
  | { action: 'nudge'; invite_id: string; link_base?: string };

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] || full;
}

function resolveLinkBase(clientBase: string | undefined): string {
  const configured = Deno.env.get('INVITE_LINK_BASE');
  if (configured) return configured.replace(/\/+$/, '');
  if (clientBase && ALLOWED_CLIENT_LINK_BASE.test(clientBase)) return clientBase.replace(/\/+$/, '');
  throw new HttpError(400, 'No invite link base configured');
}

function renderMessage(template: string, link: string): string {
  const text = template.trim();
  return text.includes(LINK_PLACEHOLDER) ? text.split(LINK_PLACEHOLDER).join(link) : `${text}\n\n${link}`;
}

/** Plain text → simple HTML, with the invite link as a real anchor + button. */
function toHtml(text: string, link: string, inviterName: string): string {
  const body = escapeHtml(text)
    .split(escapeHtml(link))
    .join(`<a href="${escapeHtml(link)}" style="color:#4F6EF7">${escapeHtml(link)}</a>`)
    .replace(/\n/g, '<br>');
  return `<!doctype html><html><body style="margin:0;background:#F4F6FF;font-family:-apple-system,Segoe UI,Roboto,sans-serif">
<div style="max-width:480px;margin:0 auto;padding:32px 24px;color:#0A0E27">
  <p style="font-size:13px;color:#6B7CA4;margin:0 0 16px">${escapeHtml(inviterName)} via MyKonnect</p>
  <p style="font-size:16px;line-height:24px;margin:0 0 24px">${body}</p>
  <a href="${escapeHtml(link)}" style="display:inline-block;background:#4F6EF7;color:#fff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:12px">Accept invite</a>
  <p style="font-size:12px;color:#6B7CA4;margin:32px 0 0">You got this because ${escapeHtml(inviterName)} added you to their Circle of Trust on MyKonnect.</p>
</div></body></html>`;
}

async function sendEmail(to: string, subject: string, text: string, html: string): Promise<void> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new HttpError(500, 'RESEND_API_KEY is not set');
  const from = Deno.env.get('INVITE_FROM_EMAIL') ?? 'MyKonnect <onboarding@resend.dev>';

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
  });
  if (!res.ok) {
    throw new Error(`Resend ${res.status}: ${await res.text()}`);
  }
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const authHeader = req.headers.get('Authorization') ?? '';

    // Identify the caller from their JWT.
    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(authHeader.slice('Bearer '.length));
    if (userErr || !userData.user) throw new HttpError(401, 'Not signed in');
    const userId = userData.user.id;

    const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: inviter } = await admin
      .from('profiles')
      .select('full_name')
      .eq('id', userId)
      .single();
    const inviterName: string = inviter?.full_name ?? 'A friend';

    const body = (await req.json()) as RequestBody;
    const linkBase = resolveLinkBase(body.link_base);
    const linkFor = (token: string) => `${linkBase}/${token}`;

    // Daily cap across invites + nudges, to keep this from being used for spam.
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [{ count: invitedToday }, { count: nudgedToday }] = await Promise.all([
      admin.from('circle_invites').select('id', { count: 'exact', head: true })
        .eq('inviter_id', userId).gte('invited_at', dayAgo),
      admin.from('circle_invites').select('id', { count: 'exact', head: true })
        .eq('inviter_id', userId).gte('last_nudged_at', dayAgo),
    ]);
    const sentToday = (invitedToday ?? 0) + (nudgedToday ?? 0);

    // ─── Send invites ────────────────────────────────────────────────────────
    if (body.action === 'send') {
      const ids = Array.isArray(body.invite_ids) ? [...new Set(body.invite_ids)] : [];
      if (ids.length === 0) throw new HttpError(400, 'invite_ids is required');
      if (ids.length > MAX_PER_REQUEST) throw new HttpError(400, `At most ${MAX_PER_REQUEST} invites at a time`);
      const message = (body.message ?? '').trim();
      if (!message) throw new HttpError(400, 'message is required');
      if (message.length > MAX_MESSAGE_LENGTH) throw new HttpError(400, 'message is too long');
      if (sentToday + ids.length > MAX_EMAILS_PER_DAY) {
        throw new HttpError(429, `You can send up to ${MAX_EMAILS_PER_DAY} invite emails a day`);
      }

      // Claim drafts → pending atomically, so a double tap can't double-send.
      const now = new Date().toISOString();
      const { data: claimed, error: claimErr } = await admin
        .from('circle_invites')
        .update({ status: 'pending', invited_at: now, updated_at: now })
        .in('id', ids)
        .eq('inviter_id', userId)
        .eq('status', 'draft')
        // Phone-only people are texted from the inviter's own phone instead.
        .not('invitee_email', 'is', null)
        .select('*');
      if (claimErr) throw claimErr;

      const sent: string[] = [];
      const failed: { id: string; error: string }[] = [];
      for (const inv of (claimed ?? []) as InviteRow[]) {
        // Already in each other's circle: the database closed it as joined.
        if (inv.status !== 'pending') continue;
        const link = linkFor(inv.token);
        const text = renderMessage(message, link);
        try {
          await sendEmail(
            inv.invitee_email!,
            `${inviterName} added you to their Circle of Trust`,
            text,
            toHtml(text, link, inviterName),
          );
          sent.push(inv.id);
        } catch (err) {
          // Roll back so the person shows "Not invited yet" and can be retried.
          await admin
            .from('circle_invites')
            .update({ status: 'draft', invited_at: null, updated_at: new Date().toISOString() })
            .eq('id', inv.id)
            .eq('status', 'pending');
          failed.push({ id: inv.id, error: err instanceof Error ? err.message : 'send failed' });
        }
      }
      const skipped = ids.filter((id) => !sent.includes(id) && !failed.some((f) => f.id === id));
      return json({ sent, failed, skipped });
    }

    // ─── Nudge ───────────────────────────────────────────────────────────────
    if (body.action === 'nudge') {
      if (!body.invite_id) throw new HttpError(400, 'invite_id is required');
      if (sentToday + 1 > MAX_EMAILS_PER_DAY) {
        throw new HttpError(429, `You can send up to ${MAX_EMAILS_PER_DAY} invite emails a day`);
      }

      const { data: before } = await admin
        .from('circle_invites')
        .select('*')
        .eq('id', body.invite_id)
        .eq('inviter_id', userId)
        .maybeSingle();
      if (!before) throw new HttpError(404, 'Invite not found');
      if (!before.invitee_email || before.channel === 'sms') {
        throw new HttpError(400, 'This person was invited by text. Nudge them from your phone instead.');
      }

      // Atomic limit check + record (pending, ≥24h since last email, < 3 nudges).
      const { data: claimedRows, error: claimErr } = await admin.rpc('claim_circle_nudge', {
        p_invite_id: body.invite_id,
        p_inviter_id: userId,
      });
      if (claimErr) throw claimErr;
      const inv = (claimedRows as InviteRow[] | null)?.[0];
      if (!inv) {
        const reason =
          before.status !== 'pending' ? 'not_pending' : before.nudge_count >= 3 ? 'max_reached' : 'cooldown';
        return json({ nudged: false, reason });
      }

      const link = linkFor(inv.token);
      const text =
        `Hi ${firstName(inv.invitee_name)}, just a friendly reminder — ${firstName(inviterName)} added you ` +
        `to their Circle of Trust on MyKonnect and would love for you to join.\n\nJoin here: ${link}`;
      try {
        await sendEmail(
          inv.invitee_email!,
          `Reminder: ${firstName(inviterName)} is waiting for you on MyKonnect`,
          text,
          toHtml(text, link, inviterName),
        );
      } catch (err) {
        // Give the nudge back if the email didn't go out.
        await admin
          .from('circle_invites')
          .update({ nudge_count: before.nudge_count, last_nudged_at: before.last_nudged_at })
          .eq('id', inv.id)
          .eq('nudge_count', inv.nudge_count);
        throw err;
      }
      return json({ nudged: true, invite: inv });
    }

    throw new HttpError(400, 'Unknown action');
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Internal error';
    return json({ error: message }, status);
  }
});
