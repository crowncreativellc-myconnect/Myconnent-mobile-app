import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSession } from './useSession';

// Demo/stub profiles (ids like "c1") aren't real users: nothing to protect.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Which of these users' trust scores the signed-in user may see, per each
 * owner's "Who can see my trust score" setting (checked server-side by
 * visible_trust_score_ids). Until the answer arrives every other user's
 * score is treated as hidden, so nothing private flashes on screen.
 *
 *   const canSee = useVisibleTrustScores([author.id]);
 *   canSee(author.id) ? author.trust_score : null
 */
export function useVisibleTrustScores(ids: (string | null | undefined)[]): (id: string | null | undefined) => boolean {
  const { userId } = useSession();
  const key = useMemo(
    () => Array.from(new Set(ids.filter((id): id is string => !!id && id !== userId && UUID_RE.test(id)))).sort().join(','),
    [ids, userId],
  );
  const [visible, setVisible] = useState<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() });

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc('visible_trust_score_ids', { ids: key.split(',') });
      if (cancelled) return;
      if (error) {
        console.warn('[useVisibleTrustScores]', error.message);
        setVisible({ key, ids: new Set() });
        return;
      }
      setVisible({ key, ids: new Set((data as string[] | null) ?? []) });
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);

  return (id) => {
    if (!id) return false;
    if (id === userId || !UUID_RE.test(id)) return true;
    return visible.key === key && visible.ids.has(id);
  };
}
