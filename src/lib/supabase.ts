import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    '[MyConnect] Missing Supabase environment variables.\n' +
      'Copy .env.example to .env and fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
  );
}

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// ─── Profile columns ──────────────────────────────────────────────────────────
// Signed-in users can only read these columns of OTHER people's profiles
// (column-level grant, migration 20261204_private_profile_columns). Never use
// select('*') on profiles: it includes private columns and is rejected. Load
// your own full profile with rpc('get_my_profile'), and other people's trust
// scores with useTrustScores() (rpc get_visible_trust_scores), which applies
// each person's "Who can see my trust score" setting.
// Kept as one string literal so supabase-js can infer result types from it.
export const PUBLIC_PROFILE_COLUMNS =
  'id, full_name, avatar_url, headline, location, bio, skill_tags, trust_tier, konnect_points, completion_rate, response_time_median_hours, total_completions, status, is_premium, joined_at, last_active_at, updated_at' as const;

// ─── Typed Table Helpers ──────────────────────────────────────────────────────

export const db = {
  profiles: () => supabase.from('profiles'),
  connections: () => supabase.from('connections'),
  shouts: () => supabase.from('shouts'),
  reviews: () => supabase.from('reviews'),
  points_ledger: () => supabase.from('points_ledger'),
  notifications: () => supabase.from('notifications'),
  hashed_contacts: () => supabase.from('hashed_contacts'),
  circle_invites: () => supabase.from('circle_invites'),
} as const;

// ─── Storage Helpers ──────────────────────────────────────────────────────────

export const storage = {
  avatars: supabase.storage.from('avatars'),
  voiceNotes: supabase.storage.from('voice-notes'),
} as const;

// ─── Edge Function Helpers ────────────────────────────────────────────────────

export async function invokeEdgeFunction<TBody, TResponse>(
  functionName: string,
  body: TBody,
): Promise<{ data: TResponse | null; error: Error | null }> {
  try {
    const { data, error } = await supabase.functions.invoke<TResponse>(functionName, {
      body: body as Record<string, unknown>,
    });
    if (error) throw error;
    return { data, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return { data: null, error: new Error(message) };
  }
}

// ─── Realtime channels ────────────────────────────────────────────────────────
// supabase.channel(name) returns the EXISTING channel when one with that name
// is still registered. If a screen remounts before its old channel is gone
// (fast navigation, onboarding → Home), adding listeners to that
// already-subscribed channel throws "cannot add postgres_changes callbacks …
// after subscribe()". So every subscription gets its own name, and cleanup
// removes the channel from the client rather than only unsubscribing.

let channelSeq = 0;

/** A new, uniquely named realtime channel. `base` is just for debugging. */
export function realtimeChannel(base: string) {
  channelSeq += 1;
  return supabase.channel(`${base}#${channelSeq}-${Math.random().toString(36).slice(2, 8)}`);
}

/** Unsubscribes and unregisters a channel. Safe to call more than once. */
export function closeRealtimeChannel(channel: ReturnType<typeof supabase.channel>): void {
  void supabase.removeChannel(channel);
}
