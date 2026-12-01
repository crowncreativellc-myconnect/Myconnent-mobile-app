import { useCallback, useEffect, useState } from 'react';
import { db, PUBLIC_PROFILE_COLUMNS } from '../lib/supabase';
import { useSession } from './useSession';
import type { UserProfile } from '../types';

/**
 * The signed-in user's accepted connections (either side of the pair),
 * resolved to profiles and sorted by name.
 */
export function useConnections() {
  const { userId } = useSession();
  const [connections, setConnections] = useState<UserProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setIsLoading(true);
    setError(null);

    const { data: rows, error: connError } = await db
      .connections()
      .select('requester_id, addressee_id')
      .eq('status', 'accepted')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);

    if (connError) {
      setError(connError.message);
      setIsLoading(false);
      return;
    }

    const otherIds = Array.from(
      new Set(
        (rows ?? []).map((r: { requester_id: string; addressee_id: string }) =>
          r.requester_id === userId ? r.addressee_id : r.requester_id,
        ),
      ),
    );

    if (otherIds.length === 0) {
      setConnections([]);
      setIsLoading(false);
      return;
    }

    const { data: profiles, error: profileError } = await db
      .profiles()
      .select(PUBLIC_PROFILE_COLUMNS)
      .in('id', otherIds)
      .order('full_name', { ascending: true });

    if (profileError) {
      setError(profileError.message);
    } else {
      setConnections((profiles ?? []) as UserProfile[]);
    }
    setIsLoading(false);
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { connections, isLoading, error, refresh };
}
