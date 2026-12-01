import { useCallback, useEffect, useState } from 'react';
import * as Linking from 'expo-linking';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase, db } from '../lib/supabase';
import { useCircleStore } from '../store/circleStore';
import { useSession } from './useSession';
import { dedupePeople, type CircleInvite, type CirclePerson, type NudgeBlockReason } from '../lib/circleInvites';
import type { ApiResult } from '../types';

/**
 * Base for personal invite links. In Expo Go this is
 * exp://<lan-ip>:8081/--/invite; in builds myconnect://invite. The server
 * appends /<token>, and uses its own INVITE_LINK_BASE instead once a real
 * domain is configured.
 */
export function inviteLinkBase(): string {
  return Linking.createURL('invite');
}

/** The user's reusable link (personal invite code), for "Share invite link". */
export function personalInviteLink(inviteCode: string): string {
  return Linking.createURL(`invite/${inviteCode}`);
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
    const channel = supabase
      .channel(`circle-invites:${userId}`)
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
      void channel.unsubscribe();
    };
  }, [live, userId, upsertInvites]);

  /** Saves people as drafts (no email is sent). Returns the saved rows. */
  const addPeople = useCallback(
    async (people: CirclePerson[]): Promise<ApiResult<CircleInvite[]>> => {
      const clean = dedupePeople(people);
      if (clean.length === 0) return { data: null, error: { message: 'Add at least one valid email.' } };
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

  return { invites, isLoaded, isRefreshing, refresh, addPeople, removeInvite, sendInvites, nudge };
}

/** Marks first-run onboarding as done so the gate stops redirecting. */
export async function markCircleOnboarded(userId: string): Promise<void> {
  const { error } = await db.profiles().update({ contacts_onboarded: true }).eq('id', userId);
  if (error) console.error('[useCircle] markCircleOnboarded:', error.message);
}
