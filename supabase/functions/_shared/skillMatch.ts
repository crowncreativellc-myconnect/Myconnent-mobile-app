// Typo- and wording-tolerant skill matching. Pure: no imports, no Deno or
// React Native APIs, so it runs in the edge functions and in Jest.
//
// This is the fallback (and sanity floor) under the AI matcher in
// parse-shout. It understands:
//   • different spellings of a tag:  "video_production" ↔ "videography"
//   • typos on either side:           "vidoegraphy" ↔ "videography"
//   • word forms:                     "photographer" ↔ "photography_film"
//   • compound tags:                  "photography_film" ↔ "film"
// It does NOT know synonyms ("lawyer" ↔ "attorney"); the AI step covers those.

/** Words that say nothing about the actual skill. */
const STOPWORDS = new Set([
  'and', 'or', 'the', 'a', 'an', 'of', 'for', 'in', 'on', 'to', 'with', 'my', 'need', 'help',
  'services', 'service', 'professional', 'professionals', 'expert', 'experts', 'specialist',
  'specialists', 'general', 'support', 'work', 'job', 'jobs', 'freelance', 'freelancer',
  'consulting', 'consultant', 'business', 'local', 'pro',
]);

/** Reduce a word to a rough stem so word forms compare equal. */
export function stem(word: string): string {
  let w = word.toLowerCase();
  // photographer / photography / photographic / videography → …graph
  w = w.replace(/(graph)(y|er|ers|ic|ics|ical)$/, '$1');
  // plumbing / plumber / designers / developer / editing / stylist
  for (const suffix of ['ations', 'ation', 'ings', 'ing', 'ers', 'er', 'ists', 'ist', 'ies', 'es', 's']) {
    if (w.length - suffix.length >= 4 && w.endsWith(suffix)) {
      w = w.slice(0, -suffix.length) + (suffix === 'ies' ? 'y' : '');
      break;
    }
  }
  return w;
}

/** Meaningful, stemmed tokens of a tag or phrase: "Video_Production" → ["video", "production"]. */
export function skillTokens(tag: string): string[] {
  return tag
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
    .map(stem);
}

/** Optimal-string-alignment distance (Levenshtein + adjacent swaps), capped. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** Do two stemmed tokens refer to the same thing (allowing typos / prefixes)? */
export function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  // "video" ⊂ "videograph", "photo" ⊂ "photograph"
  if (short.length >= 4 && long.startsWith(short)) return true;
  // Typos: 1 edit for 5–7 letters, 2 for 8+. Short words must match exactly
  // ("data" ≠ "date", "cook" ≠ "book").
  const allowed = short.length >= 8 ? 2 : short.length >= 5 ? 1 : 0;
  if (allowed > 0 && editDistance(a, b, allowed) <= allowed) return true;
  // Typo + prefix: "vidoe" vs "videograph"
  if (short.length >= 5 && editDistance(short, long.slice(0, short.length), 1) <= 1) return true;
  return false;
}

export interface SkillFit {
  /** 0–1. 0 = nothing in common. */
  fit: number;
  /** The candidate's own tags that matched, for display. */
  matched: string[];
}

/**
 * How well a person's skills cover a request. Each request tag that matches
 * any of their tags counts; extra related tags on the request don't dilute
 * the score (1 hit → 0.6, 2 → 0.84, 3 → 0.94).
 */
export function fuzzySkillFit(requestTags: string[], candidateTags: string[]): SkillFit {
  const cand = candidateTags
    .filter((t) => typeof t === 'string' && t.trim())
    .map((t) => ({ tag: t, tokens: skillTokens(t) }))
    .filter((c) => c.tokens.length > 0);
  if (cand.length === 0) return { fit: 0, matched: [] };

  let hits = 0;
  const matched = new Set<string>();
  for (const req of requestTags) {
    const reqTokens = skillTokens(req);
    if (reqTokens.length === 0) continue;
    let hit = false;
    for (const c of cand) {
      if (reqTokens.some((r) => c.tokens.some((t) => tokensMatch(r, t)))) {
        matched.add(c.tag);
        hit = true;
      }
    }
    if (hit) hits++;
  }
  const fit = hits === 0 ? 0 : 1 - Math.pow(0.4, hits);
  return { fit: Math.round(fit * 100) / 100, matched: [...matched] };
}

/** Bridge weight for an intermediate hop: new (score 0) people count half. */
export function bridgeFactor(trustScore: number | null | undefined): number {
  const s = Math.max(0, Math.min(100, Number(trustScore) || 0));
  return 0.5 + 0.5 * (s / 100);
}

/** One person's line in the AI matching prompt. */
export interface AiCandidate {
  skills: string[];
  headline: string | null;
}

/** Cleans and caps user-written profile text before it goes into a prompt. */
export function promptSafe(text: string | null | undefined, max: number): string {
  return String(text ?? '')
    .replace(/[\u0000-\u001f"`\\<>{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Parses the AI's {"matches":[{"i":0,"fit":0.9,"via":["videography"]}]} reply.
 * Ignores anything malformed, out of range, or naming skills the person
 * doesn't actually list. Returns null if the reply isn't usable at all.
 */
export function parseAiFits(
  text: string,
  candidates: AiCandidate[],
): Map<number, SkillFit> | null {
  let parsed: unknown;
  try {
    const json = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  const list = (parsed as { matches?: unknown })?.matches;
  if (!Array.isArray(list)) return null;

  const out = new Map<number, SkillFit>();
  for (const m of list) {
    const i = (m as { i?: unknown })?.i;
    const fit = (m as { fit?: unknown })?.fit;
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= candidates.length) continue;
    if (typeof fit !== 'number' || !Number.isFinite(fit)) continue;
    const own = new Set(candidates[i].skills);
    const via = Array.isArray((m as { via?: unknown }).via)
      ? ((m as { via: unknown[] }).via.filter((v) => typeof v === 'string' && own.has(v)) as string[])
      : [];
    out.set(i, { fit: Math.max(0, Math.min(1, fit)), matched: via });
  }
  return out;
}
