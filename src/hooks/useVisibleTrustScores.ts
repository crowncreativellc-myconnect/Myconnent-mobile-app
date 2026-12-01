import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from './useSession';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Trust scores the signed-in user is allowed to see, per each owner's
 * "Who can see my trust score" setting. Other people's scores are NOT
 * readable from the profiles table; this fetches them through
 * get_visible_trust_scores, which applies the setting in the database.
 *
 *   const scoreOf = useTrustScores([author.id]);
 *   const score = scoreOf(author.id); // number, or null if hidden / loading
 *
 * Your own score comes from your profile and is always returned.
 */
export function useTrustScores(ids: (string | null | undefined)[]): (id: string | null | undefined) => number | null {
  const { userId, profile } = useSession();
  const key = useMemo(
    () => Array.from(new Set(ids.filter((id): id is string => !!id && id !== userId && UUID_RE.test(id)))).sort().join(','),
    [ids, userId],
  );
  const [scores, setScores] = useState<{ key: string; byId: Map<string, number> }>({ key: '', byId: new Map() });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc('get_visible_trust_scores', { ids: key.split(',') });
      if (cancelled) return;
      if (error) {
        console.warn('[useTrustScores]', error.message);
        setScores({ key, byId: new Map() });
        return;
      }
      const rows = (data as { id: string; trust_score: number }[] | null) ?? [];
      setScores({ key, byId: new Map(rows.map((r) => [r.id, r.trust_score])) });
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);

  return (id) => {
    if (!id) return null;
    if (id === userId) return profile?.trust_score ?? null;
    if (scores.key !== key) return null;
    return scores.byId.get(id) ?? null;
  };
}
