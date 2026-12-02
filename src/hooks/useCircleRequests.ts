import { useCallback } from 'react';
import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import type { TrustTier } from '../types';

/**
 * Someone who already has an account added you to their Circle of Trust.
 * Comes from get_my_circle_requests(): a pending invite sent to your
 * confirmed sign-in email, from someone you aren't connected to yet.
 */
export interface CircleRequest {
  invite_id: string;
  inviter_id: string;
  inviter_name: string;
  inviter_avatar_url: string | null;
  inviter_headline: string | null;
  inviter_trust_tier: TrustTier | null;
  requested_at: string | null;
}

interface RequestsState {
  requests: CircleRequest[];
  isLoaded: boolean;
  setRequests: (requests: CircleRequest[]) => void;
  remove: (inviteId: string) => void;
  reset: () => void;
}

/** Shared so the Circle tab badge, Home and the Circle screen agree. */
export const useCircleRequestStore = create<RequestsState>((set) => ({
  requests: [],
  isLoaded: false,
  setRequests: (requests) => set({ requests, isLoaded: true }),
  remove: (inviteId) => set((s) => ({ requests: s.requests.filter((r) => r.invite_id !== inviteId) })),
  reset: () => set({ requests: [], isLoaded: false }),
}));

/** Fetches the caller's open Circle requests into the shared store. */
export async function refreshCircleRequests(): Promise<void> {
  const { data, error } = await supabase.rpc('get_my_circle_requests');
  if (error) {
    console.warn('[circle-requests] load failed:', error.message);
    return;
  }
  useCircleRequestStore.getState().setRequests((data ?? []) as CircleRequest[]);
}

export function useCircleRequests() {
  const requests = useCircleRequestStore((s) => s.requests);
  const isLoaded = useCircleRequestStore((s) => s.isLoaded);

  /**
   * accept = join their circle; !accept = "Not now" (hidden for you only; the
   * inviter isn't told, and a later nudge brings it back). Removed from the
   * list right away and put back if the server says no.
   */
  const respond = useCallback(
    async (request: CircleRequest, accept: boolean): Promise<{ error: string | null }> => {
      const store = useCircleRequestStore.getState();
      const before = store.requests;
      store.remove(request.invite_id);

      const { error } = await supabase.rpc('respond_circle_request', {
        p_invite_id: request.invite_id,
        p_accept: accept,
      });
      if (error) {
        // "not found" means it was already answered or withdrawn: resync.
        if (/not found/i.test(error.message)) {
          await refreshCircleRequests();
          return { error: 'This request is no longer available.' };
        }
        useCircleRequestStore.getState().setRequests(before);
        return { error: 'Couldn\'t update the request. Please try again.' };
      }
      return { error: null };
    },
    [],
  );

  return {
    requests,
    count: requests.length,
    isLoaded,
    refresh: refreshCircleRequests,
    accept: (r: CircleRequest) => respond(r, true),
    dismiss: (r: CircleRequest) => respond(r, false),
  };
}
