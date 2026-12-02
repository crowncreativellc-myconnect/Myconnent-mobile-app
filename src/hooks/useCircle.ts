import { useCallback, useEffect, useState } from 'react';
import * as Linking from 'expo-linking';
import * as SMS from 'expo-sms';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase, db, realtimeChannel, closeRealtimeChannel } from '../lib/supabase';
import { useCircleStore } from '../store/circleStore';
import { useSession } from './useSession';
import {
  dedupePeople,
  renderTextInvite,
  type CircleInvite,
  type CirclePerson,
  type NudgeBlockReason,
} from '../lib/circleInvites';
import { LINKS } from '../lib/links';
import type { ApiResult } from '../types';

/**
 * Base for invite links: the website (EXPO_PUBLIC_INVITE_LINK_BASE, e.g.
 * https://mykonnect-app.com/invite) when configured; otherwise the app's own
 * scheme (exp://<lan-ip>:8081/--/invite in Expo Go, myconnect://invite in
 * builds). The circle-invites function prefers its own INVITE_LINK_BASE
 * secret for emailed links.
 */
export function inviteLinkBase(): string {
  return LINKS.inviteBase ?? Linking.createURL('invite');
}

/** A specific invite's link: <base>/<token>. */
export function inviteLinkFor(token: string): string {
  return `${inviteLinkBase()}/${token}`;
}

/** The user's reusable link (personal invite code), for "Share invite link". */
export function personalInviteLink(inviteCode: string): string {
  return `${inviteLinkBase()}/${inviteCode}`;
}

async function callCircleFunction<T>(body: Record<string, unknown>): Promise<ApiResult<T>> {
  const { data, error } = await supabase.functions.invoke<T>('circle-invites', { body });
  if (error) {
    let message = error.message;
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = (await error.context.json()) as { error?: string };
        if (payload.error) message = payload.error;
      } catch {
        // keep the generic message
      }
    }
    return { data: null, error: { message } };
  }
  return { data: data as T, error: null };
}

export interface SendInvitesResult {
  sent: string[];
  failed: { id: string; error: string }[];
  skipped: string[];
}

export interface TextInvitesResult {
  texted: string[];
  cancelled: string[];
}

export type NudgeResult =
  | { nudged: true; invite: CircleInvite }
  | { nudged: false; reason: NudgeBlockReason };

/**
 * Circle of Trust invites for the signed-in user. Pass `live: true` on the
 * screen that should react to people joining in real time (Home).
 */
export function useCircle({ live = false }: { live?: boolean } = {}) {
  const { userId } = useSession();
  const invites = useCircleStore((s) => s.invites);
  const isLoaded = useCircleStore((s) => s.isLoaded);
  const setInvites = useCircleStore((s) => s.setInvites);
  const upsertInvites = useCircleStore((s) => s.upsertInvites);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setIsRefreshing(true);
    const { data, error } = await supabase
      .from('circle_invites')
      .select('*')
      .eq('inviter_id', userId)
      .neq('status', 'removed')
      .order('created_at', { ascending: true });
    setIsRefreshing(false);
    if (error) {
      console.error('[useCircle] load failed:', error.message);
      return;
    }
    setInvites((data ?? []) as CircleInvite[]);
  }, [userId, setInvites]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!live || !userId) return;
    const channel = realtimeChannel(`circle-invites:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'circle_invites', filter: `inviter_id=eq.${userId}` },
        (payload) => {
          if (payload.new && 'id' in payload.new) {
            upsertInvites([payload.new as CircleInvite]);
          }
        },
      )
      .subscribe();
    return () => {
      closeRealtimeChannel(channel);
    };
  }, [live, userId, upsertInvites]);

  /** Saves people as drafts (no email is sent). Returns the saved rows. */
  const addPeople = useCallback(
    async (people: CirclePerson[]): Promise<ApiResult<CircleInvite[]>> => {
      const clean = dedupePeople(people);
      if (clean.length === 0) return { data: null, error: { message: 'Add at least one valid email or mobile number.' } };
      const { data, error } = await supabase.rpc('add_circle_people', { people: clean });
      if (error) return { data: null, error: { message: error.message } };
      const rows = (data ?? []) as CircleInvite[];
      upsertInvites(rows);
      return { data: rows, error: null };
    },
    [upsertInvites],
  );

  const removeInvite = useCallback(
    async (inviteId: string): Promise<ApiResult<null>> => {
      const { data, error } = await supabase.rpc('remove_circle_invite', { invite_id: inviteId });
      if (error) return { data: null, error: { message: error.message } };
      upsertInvites([data as CircleInvite]);
      return { data: null, error: null };
    },
    [upsertInvites],
  );

  /** Emails the given draft invites. Only call from an explicit "Send" tap. */
  const sendInvites = useCallback(
    async (inviteIds: string[], message: string): Promise<ApiResult<SendInvitesResult>> => {
      const result = await callCircleFunction<SendInvitesResult>({
        action: 'send',
        invite_ids: inviteIds,
        message,
        link_base: inviteLinkBase(),
      });
      await refresh();
      return result;
    },
    [refresh],
  );

  /** Emails a reminder. Only call from an explicit "Nudge" tap. */
  const nudge = useCallback(
    async (inviteId: string): Promise<ApiResult<NudgeResult>> => {
      const result = await callCircleFunction<NudgeResult>({
        action: 'nudge',
        invite_id: inviteId,
        link_base: inviteLinkBase(),
      });
      if (result.data?.nudged) upsertInvites([result.data.invite]);
      return result;
    },
    [upsertInvites],
  );

  /**
   * Texts each invite from the user's own phone, one Messages composer at a
   * time (each person gets their own link, and a group text would expose
   * everyone's numbers). Invites the user actually sent are recorded as
   * invited (or as a nudge, for a reminder). `message` uses the same
   * [invite link] placeholder as email.
   */
  const textInvites = useCallback(
    async (targets: CircleInvite[], message: string): Promise<ApiResult<TextInvitesResult>> => {
      if (!(await SMS.isAvailableAsync())) {
        return { data: null, error: { message: 'This device can\'t send text messages.' } };
      }
      const texted: string[] = [];
      const cancelled: string[] = [];
      for (const inv of targets) {
        if (!inv.invitee_phone) continue;
        const body = renderTextInvite(message, inviteLinkFor(inv.token), LINKS.appDownload);
        try {
          const { result } = await SMS.sendSMSAsync([inv.invitee_phone], body);
          // iOS reports 'sent' / 'cancelled'; Android always reports 'unknown'.
          if (result === 'cancelled') cancelled.push(inv.id);
          else texted.push(inv.id);
        } catch {
          cancelled.push(inv.id);
        }
      }
      if (texted.length > 0) {
        const { data, error } = await supabase.rpc('mark_circle_invites_texted', { invite_ids: texted });
        if (error) return { data: null, error: { message: error.message } };
        upsertInvites((data ?? []) as CircleInvite[]);
      }
      return { data: { texted, cancelled }, error: null };
    },
    [upsertInvites],
  );

  return { invites, isLoaded, isRefreshing, refresh, addPeople, removeInvite, sendInvites, nudge, textInvites };
}

/** Marks first-run onboarding as done so the gate stops redirecting. */
export async function markCircleOnboarded(userId: string): Promise<void> {
  const { error } = await db.profiles().update({ contacts_onboarded: true }).eq('id', userId);
  if (error) console.error('[useCircle] markCircleOnboarded:', error.message);
}
