# Trust score

Every profile has a trust score (0–100) and a tier. Both are calculated by the
database (`supabase/migrations/20261213_trust_score.sql`); nobody can set
their own.

## Score

| Part | Max | How |
|---|---|---|
| Jobs completed | 35 | `35 × (1 − 0.85^jobs)`: 1 job ≈ 5, 5 ≈ 19, 10 ≈ 28, 20 ≈ 34. *Jobs* = shout-outs you helped complete, **plus your first completed shout-out as a poster** (it counts once; later ones add nothing). |
| Review rating | 30 | Only reviews you got as the helper. The average is pulled toward 4★ by 3 imaginary reviews and scaled by `n/(n+2)`, so one review can't swing it. |
| Reliability | 20 | Completed ÷ (completed + accepted but left unfinished for 30+ days). 10 until there are 2 such jobs. |
| Responsiveness | 10 | Median time from a shout-out being posted to you accepting it: under 2h = 10, under 12h = 7, under 2 days = 4, slower = 0. 5 with no history. |
| Tenure & circle | 5 | 1 per full month on MyKonnect (max 3), +2 with 5+ people in your circle |
| Penalties | – | −10 per moderation violation; suspended accounts are 0 |

A brand-new user is 15. Posting and completing your first shout-out adds ~5.
Only helping raises the score after that.

## Tiers

| Tier | Needs |
|---|---|
| Trusted | Score 70+, 10+ jobs helped, 4.5★+ average as helper |
| Connector | Score 40+, 3+ jobs helped |
| Member | Everyone else |
| Founding | Given by MyKonnect to early users; never changed automatically |

Moving up to Connector or Trusted sends a push (`trust_tier_upgrade`).

## When it updates

Immediately when a shout-out is accepted, completed or cancelled, a review is
left, a circle connection is made or removed, or moderation changes. A nightly
job (`refresh-trust-scores`, pg_cron, 08:15 UTC) refreshes the time-based
parts. Also kept up to date: `total_completions` (jobs helped),
`completion_rate` (0–1) and `response_time_median_hours`.

## Where it's used

Friend-of-a-friend matching weights each in-between person by
`0.5 + 0.5 × score/100` (`bridgeFactor` in `supabase/functions/_shared/skillMatch.ts`).
Who can see a score is controlled by the owner's `trust_score_visibility`.
