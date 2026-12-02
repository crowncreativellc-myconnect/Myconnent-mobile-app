// supabase/functions/parse-shout/index.ts
// Deploy with: supabase functions deploy parse-shout

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { effectiveTier, type SubscriptionTier } from '../_shared/subscriptionTier.ts';
import { bridgeFactor, fuzzySkillFit, type SkillFit } from '../_shared/skillMatch.ts';
import { aiSkillFits } from '../_shared/aiMatch.ts';

// ─── Feature flags (mirrored from src/constants/featureFlags.ts) ──────────────
// IMPORTANT: keep these in sync with the client-side flags. Flipping a flag
// here is what actually unlocks deeper matching in production.
const FEATURE_FLAGS = {
  DEGREE_3_4_MATCHING: false,
  DEGREE_5_6_MATCHING: false,
} as const;

// A person must fit the request at least this well (0–1) to be matched (and
// pushed). 0.5 keeps "closely related" (AI 0.7) and drops "loosely related"
// (AI 0.4), e.g. a wedding planner for a wedding videography request.
const MIN_FIT = 0.5;
// Most people sent to the AI matcher in one request (closest degrees first).
const MAX_AI_CANDIDATES = 120;
// Model for the parse step. (Semantic matching: see _shared/aiMatch.ts.)
const PARSE_MODEL = 'claude-haiku-4-5-20251001';

// ─── Types ───────────────────────────────────────────────────────────────────
type MatchDegree = 1 | 2 | 3 | 4 | 5 | 6;

interface ParseRequest {
  raw_text?: string;
  /** Parse only; matching happens after posting (match_shout_id). */
  skip_matching?: boolean;
  /** Find + save matches for one of the caller's own active shouts. */
  rematch_shout_id?: string;
  /**
   * With rematch_shout_id: re-run the parser first (default true; used by
   * "Find matches again" on old shouts). A just-posted shout passes false to
   * reuse the tags it was saved with.
   */
  reparse?: boolean;
  // Older app builds also send author_id / subscription_tier. Both are
  // IGNORED: the author is the authenticated caller and the tier is read
  // from their profile, so a client can't match as someone else or claim a
  // plan it hasn't paid for.
}

/** Just what we need from a caller-scoped Supabase client. */
interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/**
 * Resolves the caller from their JWT and reads their plan from the database.
 * The anon key is itself a valid JWT, so getUser() (not just "a JWT was
 * sent") is what proves a real signed-in user.
 */
async function resolveCaller(
  req: Request,
): Promise<{ userId: string; tier: SubscriptionTier; userClient: RpcClient } | null> {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!supabaseUrl || !anonKey || !serviceKey || !authHeader.startsWith('Bearer ')) return null;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  // Pass the token explicitly: without a stored session, getUser() with no
  // argument can't see the Authorization header on some supabase-js versions
  // (2.39 treated every caller as signed out).
  const { data, error } = await userClient.auth.getUser(authHeader.slice('Bearer '.length));
  if (error || !data.user) return null;

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: profile } = await admin
    .from('profiles')
    .select('subscription_tier, premium_expires_at')
    .eq('id', data.user.id)
    .single();

  // Set only by the RevenueCat sync; a lapsed plan counts as free.
  const tier = effectiveTier(profile?.subscription_tier, profile?.premium_expires_at);
  return { userId: data.user.id, tier, userClient: userClient as unknown as RpcClient };
}

interface TrustPathHop {
  user_id: string;
  full_name: string;
  trust_tier: 'Member' | 'Connector' | 'Trusted' | 'Founding';
  /** null when the caller isn't allowed to see it */
  trust_score: number | null;
  avatar_url: string | null;
  degree: MatchDegree;
}

interface MatchPreview {
  matched_user_id: string;
  degree: MatchDegree;
  trust_path: TrustPathHop[];
  final_score: number;
  skill_overlap: string[];
  // Set when the match is bridged silently via shared hashed contacts rather
  // than a walkable connections path. The client renders "N shared contacts"
  // instead of a member name for the bridge hop.
  ghost_bridge_count?: number;
}

interface ParseResponse {
  skill_tags: string[];
  urgency: 'routine' | 'urgent' | 'asap';
  complexity: 'simple_task' | 'project' | 'ongoing';
  format: 'in_person' | 'remote' | 'async';
  draft_text: string;
  confidence: number;
  matches?: MatchPreview[];
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ─── Max-degree resolver (mirrors getMaxDegreeForUser) ────────────────────────
function getMaxDegreeForUser(tier: SubscriptionTier): MatchDegree {
  if (tier === 'corporate' && FEATURE_FLAGS.DEGREE_5_6_MATCHING) return 6;
  if ((tier === 'corporate' || tier === 'premium') && FEATURE_FLAGS.DEGREE_3_4_MATCHING) return 4;
  return 2;
}

/**
 * Matching runs with the service role and sees every score. Before anything
 * goes back to the caller, blank out the trust scores of people whose
 * "Who can see my trust score" setting hides them from this caller
 * (visible_trust_score_ids runs as the caller). Fails closed: if the check
 * errors, every score except the caller's own is removed.
 */
async function maskHiddenTrustScores(
  userClient: RpcClient,
  matches: MatchPreview[],
): Promise<MatchPreview[]> {
  const ids = [...new Set(matches.flatMap((m) => m.trust_path.map((h) => h.user_id)).filter(Boolean))];
  let visible = new Set<string>();
  if (ids.length > 0) {
    const { data, error } = await userClient.rpc('visible_trust_score_ids', { ids });
    if (error) console.error('[parse-shout] visible_trust_score_ids failed:', error.message);
    else visible = new Set((data as string[] | null) ?? []);
  }
  return matches.map((m) => ({
    ...m,
    trust_path: m.trust_path.map((h) => ({ ...h, trust_score: visible.has(h.user_id) ? h.trust_score : null })),
  }));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Vague tags that match everyone and help no one.
const CATCH_ALL_TAGS = new Set([
  'professional_services', 'services', 'service', 'general_help', 'help', 'general', 'other',
  'misc', 'miscellaneous', 'support', 'assistance', 'freelance', 'consulting',
]);

const PARSE_SYSTEM_PROMPT = `You are the AI parser for MyKonnect, a professional trust network.
Your job is to extract structured information from a user's request for help.

ALWAYS respond with ONLY valid JSON matching this exact schema:
{
  "skill_tags": string[],       // 2-5 snake_case skill tags (e.g. "contract_law", "react_native")
  "urgency": "routine" | "urgent" | "asap",
  "complexity": "simple_task" | "project" | "ongoing",
  "format": "in_person" | "remote" | "async",
  "draft_text": string,         // Clean, professional 1-2 sentence shout-out ready to send
  "confidence": number          // 0.0–1.0 how confident you are in the parse
}

Guidelines:
- People type fast. Requests may be misspelled, abbreviated or a single word ("vidoegrapher", "plumer asap", "need dj"). Work out what they mean and always use correctly spelled words in skill_tags and draft_text.
- A one- or two-word request is valid: treat the word(s) as the skill they need.
- skill_tags: FIRST the exact skill(s) the person asked for, spelled correctly (e.g. "videography"), THEN 1-3 closely related skills a person who could help would likely list on their profile (e.g. "video_production", "video_editing", "film").
- Never use vague catch-all tags such as "professional_services", "services", "general_help" or "consulting" unless consulting is literally the skill.
- urgency: asap = hours, urgent = 1-3 days, routine = flexible
- complexity: simple_task = one-off, project = defined scope, ongoing = recurring
- draft_text should be professional, concise, and start with "Need" or "Looking for"
- Do NOT include markdown, explanation, or any text outside the JSON object.

SLANG AWARENESS — users may write in Gen Z or informal language. Translate to professional language in draft_text and extract accurate skill_tags:

Cannabis / regulated industry slang (treat as cannabis_industry, cannabis_law, or dispensary_operations context):
- zaaa / zaza / za → cannabis / marijuana
- gas / loud / exotic / fire / fye → high-quality cannabis product
- boof / reggie / mids → cannabis (lower grade)
- chronic / kush / green / herb / bud / tree → cannabis
- cart / cartridge / dab / wax / shatter → cannabis concentrate / vape product
- plug (in product context) → supplier / vendor

Business & hustle slang:
- "secure the bag" / "bag secured" → close a business deal / generate revenue
- "the bag" → revenue / income / funding
- "my grind" / "on my grind" → entrepreneurship / business development
- "CEO era" / "in my ___ era" → current professional focus area
- "drop" / "drops" → product launch / content release
- "collab" → collaboration / partnership
- "plug" (person context) → industry connection / warm introduction
- "clout" → social media influence / brand awareness / audience reach
- "drip" / "fit" → fashion design / brand aesthetic / visual identity
- "vibe" / "vibes" → brand culture / aesthetic / tone of voice
- "lowkey" / "highkey" → remove or replace with "somewhat" / "very"
- "no cap" / "fr fr" / "on god" → truthfulness markers — omit from draft_text
- "hits different" → unique value proposition / stands out in the market
- "bussin" → high quality (food, product, service)
- "slay" / "slaying" → excelling / performing exceptionally well
- "it's giving ___" → it resembles / it has the aesthetic of
- "understood the assignment" → delivered exactly what was needed
- "main character energy" → confident / self-directed leadership
- "rent free" → top-of-mind concern / persistent challenge
- "W" / "L" → win / loss (business outcome)
- "glow up" → brand refresh / transformation / rebrand
- "come through" → deliver / show up / help out
- "on fleek" → perfectly executed
- "goat" → top performer / expert
- "big moves" → significant business decisions or strategy
- "level up" → scale / grow / improve
- "ate (that)" → executed perfectly
- "mogging" → outperforming / dominating the market
- "rizz" (in business context) → charisma / sales presence / pitch quality
- "based" → reliable / principled / authentic brand positioning
- "NPC" → disengaged / passive (use to infer need for engagement strategy)

If slang is ambiguous (e.g. "plug" could be a person or product), infer from context.
Always write draft_text in clear professional English regardless of input slang.`;

function textOf(content: Array<{ type: string; text?: string }>): string {
  return content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
}

/** Turns free text into the structured shout (tags, urgency, cleaned-up text). */
async function parseRequestText(ai: Anthropic, rawText: string): Promise<ParseResponse> {
  const message = await ai.messages.create({
    model: PARSE_MODEL,
    max_tokens: 400,
    system: PARSE_SYSTEM_PROMPT,
    messages: [{ role: 'user', content: rawText }],
  });
  const content = textOf(message.content as Array<{ type: string; text?: string }>) || '{}';
  // Claude sometimes wraps JSON in ```json fences despite the prompt.
  const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  const parsed = JSON.parse(jsonText) as ParseResponse;

  // Normalise tags: snake_case, no catch-alls, no duplicates. If the model
  // only produced catch-alls, fall back to the user's own words.
  const clean = (t: string) => t.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  let tags = [...new Set((parsed.skill_tags ?? []).map(clean).filter((t) => t && !CATCH_ALL_TAGS.has(t)))];
  if (tags.length === 0) {
    tags = [...new Set(rawText.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4))].slice(0, 3);
  }
  parsed.skill_tags = tags.slice(0, 6);
  return parsed;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const caller = await resolveCaller(req);
    if (!caller) return json({ error: 'Not signed in' }, 401);

    const body = (await req.json()) as ParseRequest;
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured');
    const ai = new Anthropic({ apiKey });

    // ── Re-match one of your own active shouts ──────────────────────────────
    if (typeof body.rematch_shout_id === 'string') {
      return await rematchShout(ai, caller, body.rematch_shout_id, body.reparse !== false);
    }

    const rawText = body.raw_text;
    if (!rawText || rawText.trim().length < 3) {
      return json({ error: 'raw_text is required and must be at least 3 characters' }, 400);
    }

    const parsed = await parseRequestText(ai, rawText);
    if (body.skip_matching) return json(parsed);

    // ── Matching (best effort: the parse is still returned if it fails) ─────
    // Older app builds match before posting; current builds post first and
    // call { rematch_shout_id, reparse: false }.
    try {
      const matches = await findMatchesForShout(ai, caller.userId, caller.tier, {
        rawText,
        draftText: parsed.draft_text,
        tags: parsed.skill_tags,
      });
      if (matches.length > 0) {
        parsed.matches = await maskHiddenTrustScores(caller.userClient, matches);
      }
    } catch (matchErr) {
      console.error('[parse-shout] match phase failed:', matchErr);
    }

    return json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal error';
    return json({ error: message }, 500);
  }
});

/**
 * Finds and saves matches for an active shout the caller posted (which
 * notifies anyone newly matched). reparse=true also re-runs the parser first,
 * for shouts posted before it understood typos and related skills.
 */
async function rematchShout(
  ai: Anthropic,
  caller: { userId: string; tier: SubscriptionTier; userClient: RpcClient },
  shoutId: string,
  reparse: boolean,
): Promise<Response> {
  const supa = serviceClient();
  if (!supa) return json({ error: 'Not configured' }, 500);

  const { data: shout, error } = await supa
    .from('shouts')
    .select('id, author_id, status, raw_text, draft_text, skill_tags, is_direct')
    .eq('id', shoutId)
    .maybeSingle();
  if (error) return json({ error: 'Could not load shout' }, 500);
  if (!shout || shout.author_id !== caller.userId) return json({ error: 'Shout not found' }, 404);
  if (shout.status !== 'active') return json({ error: 'Only open shout-outs can be re-matched' }, 409);
  // A direct ask stays with the person it was sent to.
  if (shout.is_direct) return json({ error: 'Direct asks aren\'t re-matched' }, 409);

  const rawText = String(shout.raw_text || shout.draft_text || '');
  const storedTags = (shout.skill_tags as string[] | null) ?? [];
  const parsed = reparse || storedTags.length === 0
    ? await parseRequestText(ai, rawText)
    : { skill_tags: storedTags, draft_text: String(shout.draft_text || rawText) };
  const matches = await findMatchesForShout(ai, caller.userId, caller.tier, {
    rawText,
    draftText: parsed.draft_text,
    tags: parsed.skill_tags,
  });
  const best = matches[0];

  const { error: upErr } = await supa
    .from('shouts')
    .update({
      skill_tags: parsed.skill_tags,
      matched_user_ids: matches.map((m) => m.matched_user_id),
      match_degree: best?.degree ?? null,
      trust_path: best?.trust_path ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', shoutId)
    .eq('author_id', caller.userId);
  if (upErr) return json({ error: 'Could not save matches' }, 500);

  return json({
    skill_tags: parsed.skill_tags,
    matches: await maskHiddenTrustScores(caller.userClient, matches),
  });
}

function serviceClient(): SupabaseClient | null {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
}

// ─── Match phase ──────────────────────────────────────────────────────────────
// 1. Gather everyone the author can reach: their network up to the degree
//    their plan allows (get_connections_at_degree, shortest path each), plus
//    people bridged silently through shared hashed contacts.
// 2. Drop anyone whose "Who can shout-out to me" setting excludes the author.
// 3. Score how well each person's skills fit the request:
//      • AI (MATCH_MODEL) judges meaning, so misspellings, synonyms and
//        related skills work on both sides ("vidoegraphy" ↔ "film").
//      • fuzzySkillFit() catches typos/word forms without AI, and is the
//        whole score if the AI call fails.
// 4. Rank by fit × closeness × trust of the people in between; keep the top 3.

interface RequestInfo {
  rawText: string;
  draftText: string;
  tags: string[];
}

interface Reach {
  id: string;
  degree: MatchDegree;
  /** [author, …, candidate] for network matches; null for contact bridges. */
  path: string[] | null;
  ghostCount?: number;
}

type ProfileRow = {
  id: string;
  full_name: string;
  trust_tier: TrustPathHop['trust_tier'];
  trust_score: number | null;
  avatar_url: string | null;
  skill_tags: string[] | null;
  headline: string | null;
  is_suspended: boolean | null;
};

async function findMatchesForShout(
  ai: Anthropic,
  authorId: string,
  subscriptionTier: SubscriptionTier,
  request: RequestInfo,
): Promise<MatchPreview[]> {
  const supa = serviceClient();
  if (!supa) {
    console.warn('[parse-shout] service-role env missing; skipping match phase');
    return [];
  }
  const maxDegree = getMaxDegreeForUser(subscriptionTier);

  // ── 1. Reach ──────────────────────────────────────────────────────────────
  const reach = new Map<string, Reach>();
  const { data: walkRows, error: walkErr } = await supa.rpc('get_connections_at_degree', {
    start_user_id: authorId,
    target_degree: maxDegree,
  });
  if (walkErr) console.error('[parse-shout] graph walk failed:', walkErr.message);
  for (const r of (walkRows as { profile_id: string; path: string[]; degree: number }[] | null) ?? []) {
    if (r.profile_id === authorId || reach.has(r.profile_id)) continue;
    reach.set(r.profile_id, {
      id: r.profile_id,
      degree: Math.min(Math.max(r.degree, 1), 6) as MatchDegree,
      path: r.path,
    });
  }
  for (const [id, count] of await sharedContactCounts(supa, authorId)) {
    if (!reach.has(id)) reach.set(id, { id, degree: 2, path: null, ghostCount: count });
  }
  if (reach.size === 0) return [];

  // ── 2. Privacy ────────────────────────────────────────────────────────────
  const allowed = await allowedRecipients(supa, [...reach.values()]);
  if (allowed.length === 0) return [];

  // ── Profiles for candidates and the people in between ────────────────────
  const hopIds = new Set<string>();
  for (const r of allowed) for (const id of r.path?.slice(1) ?? []) hopIds.add(id);
  const ids = [...new Set([...allowed.map((r) => r.id), ...hopIds])];
  const { data: profRows, error: profErr } = await supa
    .from('profiles')
    .select('id, full_name, trust_tier, trust_score, avatar_url, skill_tags, headline, is_suspended')
    .in('id', ids);
  if (profErr || !profRows) {
    console.error('[parse-shout] profile fetch failed:', profErr?.message);
    return [];
  }
  const profileById = new Map((profRows as ProfileRow[]).map((p) => [p.id, p]));

  const pool = allowed
    .filter((r) => {
      const p = profileById.get(r.id);
      return p && !p.is_suspended && ((p.skill_tags?.length ?? 0) > 0 || !!p.headline);
    })
    .sort((a, b) => a.degree - b.degree);
  if (pool.length === 0) return [];

  // ── 3. Skill fit ──────────────────────────────────────────────────────────
  const aiPool = pool.slice(0, MAX_AI_CANDIDATES);
  const aiFits = await aiSkillFits(
    ai,
    request,
    aiPool.map((r) => {
      const p = profileById.get(r.id)!;
      return { skills: p.skill_tags ?? [], headline: p.headline };
    }),
  );

  // ── 4. Rank ───────────────────────────────────────────────────────────────
  const scored: MatchPreview[] = [];
  pool.forEach((r, i) => {
    const p = profileById.get(r.id)!;
    const skills = p.skill_tags ?? [];
    const fuzzy = fuzzySkillFit(request.tags, p.headline ? [...skills, p.headline] : skills);
    const fuzzyMatched = fuzzy.matched.filter((t) => skills.includes(t));
    const aiFit: SkillFit | undefined = i < aiPool.length ? aiFits?.get(i) : undefined;

    // With the AI available it leads. A strong word-level match (2+ of the
    // request's skills) still counts, discounted, in case the AI under-rated
    // someone; a single shared word ("wedding") can't override the AI.
    const fit = aiFits
      ? Math.max(aiFit?.fit ?? 0, fuzzy.fit >= 0.84 ? fuzzy.fit * 0.75 : 0)
      : fuzzy.fit;
    if (fit < MIN_FIT) return;

    const overlap = aiFit?.matched.length ? aiFit.matched : fuzzyMatched;
    const closeness = Math.pow(0.85, r.degree - 1);

    if (r.path === null) {
      // Bridged through shared phone contacts: modest weight, grows with count.
      const bridge = Math.min(0.4 + 0.15 * Math.min(r.ghostCount ?? 1, 3), 0.85);
      scored.push({
        matched_user_id: r.id,
        degree: 2,
        trust_path: [hopOf(p, 2)],
        final_score: round(fit * 0.85 * bridge),
        skill_overlap: overlap,
        ghost_bridge_count: r.ghostCount ?? 1,
      });
      return;
    }

    let bridgeWeight = 1;
    const trustPath: TrustPathHop[] = [];
    for (let h = 1; h < r.path.length; h++) {
      const hop = profileById.get(r.path[h]);
      if (!hop) continue;
      trustPath.push(hopOf(hop, Math.min(h, 6) as MatchDegree));
      if (h < r.path.length - 1) bridgeWeight *= bridgeFactor(hop.trust_score);
    }
    scored.push({
      matched_user_id: r.id,
      degree: r.degree,
      trust_path: trustPath,
      final_score: round(fit * closeness * bridgeWeight),
      skill_overlap: overlap,
    });
  });

  return scored.sort((a, b) => b.final_score - a.final_score).slice(0, 3);
}

function round(n: number): number {
  return Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
}

function hopOf(p: ProfileRow, degree: MatchDegree): TrustPathHop {
  return {
    user_id: p.id,
    full_name: p.full_name,
    trust_tier: p.trust_tier,
    trust_score: p.trust_score ?? 0,
    avatar_url: p.avatar_url,
    degree,
  };
}

// Settings → Privacy & Trust → "Who can shout-out to me". Mirrors
// public.can_shout_to(), which also strips these people from
// shouts.matched_user_ids on save, so this is the first of two checks.
async function allowedRecipients(supa: SupabaseClient, candidates: Reach[]): Promise<Reach[]> {
  if (candidates.length === 0) return candidates;
  const { data, error } = await supa
    .from('profiles')
    .select('id, shout_permission, contact_discovery')
    .in('id', candidates.map((c) => c.id));
  if (error || !data) {
    // Fail closed: never shout at someone whose settings we couldn't read.
    console.error('[allowedRecipients] privacy lookup failed:', error);
    return [];
  }
  type Privacy = { id: string; shout_permission: string; contact_discovery: boolean };
  const byId = new Map((data as Privacy[]).map((p) => [p.id, p]));
  return candidates.filter((c) => {
    const p = byId.get(c.id);
    if (!p) return false;
    const viaContacts = c.path === null;
    if (viaContacts && !p.contact_discovery) return false;
    switch (p.shout_permission) {
      case 'anyone':
        return true;
      case 'network':
        return viaContacts || c.degree <= 2;
      case 'circle':
        return !viaContacts && c.degree === 1;
      default: // 'nobody'
        return false;
    }
  });
}

/** People who share hashed phone/email contacts with the author → shared count. */
async function sharedContactCounts(supa: SupabaseClient, authorId: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const { data: mine } = await supa.from('hashed_contacts').select('hash').eq('user_id', authorId);
  const hashes = ((mine ?? []) as { hash: string }[]).map((r) => r.hash);
  if (hashes.length === 0) return counts;
  const { data: rows, error } = await supa.from('hashed_contacts').select('user_id').in('hash', hashes);
  if (error || !rows) return counts;
  for (const r of rows as { user_id: string }[]) {
    if (r.user_id === authorId) continue;
    counts.set(r.user_id, (counts.get(r.user_id) ?? 0) + 1);
  }
  return counts;
}
