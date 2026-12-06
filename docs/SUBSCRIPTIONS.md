# Subscriptions (RevenueCat): go-live checklist

Premium subscriptions are fully built but **switched off**. While
`FEATURE_FLAGS.PREMIUM_SUBSCRIPTIONS` is `false` (or no RevenueCat key is in
the build), the app shows "Subscription: Free (beta)" and never touches the
RevenueCat SDK.

## How it works

```
App (Apple payment sheet) → RevenueCat → webhook → Supabase edge function
  → profiles.subscription_tier / is_premium / premium_expires_at
```

- **Source of truth is the database.** Only the `revenuecat-webhook` and
  `sync-subscription` edge functions (service role) write the plan, and they
  always re-read it from RevenueCat's API instead of trusting the request.
  Users can't edit these columns (`protect_profile_server_columns`) and other
  users can't read them (column grants).
- A lapsed plan counts as free even if the expiry webhook is missed
  (`effectiveTier` in `supabase/functions/_shared/subscriptionTier.ts`).
- `parse-shout` reads the tier server-side to decide matching depth.

| Piece | File |
|---|---|
| Tier logic (shared by app + server) | `supabase/functions/_shared/subscriptionTier.ts` |
| RevenueCat REST sync | `supabase/functions/_shared/revenuecat.ts` |
| Webhook | `supabase/functions/revenuecat-webhook/` |
| Post-purchase refresh | `supabase/functions/sync-subscription/` |
| DB columns + event log | `supabase/migrations/20261206_subscriptions.sql` |
| SDK wrapper | `src/lib/purchases.ts` |
| Hook | `src/hooks/useSubscription.ts` |
| Paywall / manage screen | `app/(app)/upgrade.tsx` |
| Benefits copy, product ids | `src/constants/plans.ts` |

## Pricing

| Product id | Price | Intro offer |
|---|---|---|
| `mykonnect_premium_monthly` | $6.99 / month | Founding member: $3.99 / month |
| `mykonnect_premium_annual` | $49.99 / year | 7-day free trial; Founding member: $29.99 first year |

Prices live in App Store Connect only; the app shows whatever the store returns.

## Go-live steps

### 1. App Store Connect
1. Agreements, Tax, and Banking → accept the **Paid Apps** agreement, add bank + tax info.
2. Apply for the **App Store Small Business Program** (15% commission).
3. Your app → Subscriptions → create group **MyKonnect Premium** with the two
   products above (ids must match exactly). Add display name, description and
   a review screenshot of the upgrade screen.
4. Add introductory offers (free trial on annual, founding-member prices).
5. Users and Access → Integrations → **In-App Purchase** key → generate, download the `.p8`.
6. Users and Access → Sandbox → add tester accounts.

### 2. RevenueCat (app.revenuecat.com)
1. Create project **MyKonnect** → add an App Store app, bundle id `com.mykonnect.app`,
   upload the In-App Purchase key (`.p8`, key id, issuer id).
2. Products → import both products.
3. Entitlements → create **`premium`** and attach both products. (Create
   **`corporate`** later if Corporate is ever sold in-app.)
4. Offerings → the **`default`** offering (mark as current) with packages
   `$rc_monthly` → monthly product and `$rc_annual` → annual product.
5. API keys → copy the **public iOS key** (`appl_…`) and a **secret key** (`sk_…`).
6. Integrations → Webhooks → URL
   `https://ssfzfqtginfqebmklhcz.supabase.co/functions/v1/revenuecat-webhook`,
   Authorization header = a long random string (same as `REVENUECAT_WEBHOOK_AUTH`).

### 3. Supabase
The migration and functions below were **already applied/deployed on
2026-12-02** (inert until the secrets exist). At go-live only the secrets are
needed; re-run the deploys only if the code changed.
```sh
supabase db push                       # applies 20261206_subscriptions.sql
supabase secrets set REVENUECAT_SECRET_API_KEY=sk_... REVENUECAT_WEBHOOK_AUTH=<random>
supabase functions deploy revenuecat-webhook --no-verify-jwt
supabase functions deploy sync-subscription
supabase functions deploy parse-shout
```
Then press **Send test event** in RevenueCat; it should return 200 and a
`TEST` row should appear in `subscription_events`.

### 4. App
1. `eas env:create --name EXPO_PUBLIC_REVENUECAT_IOS_KEY --value appl_... --environment production` (and preview).
2. In `src/constants/featureFlags.ts` set `PREMIUM_SUBSCRIPTIONS: true`, plus
   whatever Premium unlocks (`DEGREE_3_4_MATCHING`, and mirror it in
   `supabase/functions/parse-shout/index.ts`). The paywall only lists benefits
   whose flag is on.
3. Build, test a sandbox purchase on a real device (TestFlight purchases are
   free sandbox purchases), restore, and cancel.
4. Submit the build **with the subscriptions attached** in App Store Connect:
   the first subscription is reviewed together with an app version.

### 5. Privacy disclosures (before that submission)
1. App Store Connect → App Privacy: add **Purchases → Purchase History**
   (linked to the user, used for app functionality).
2. `website/privacy.html`: add RevenueCat (subscription management) and Apple
   (payment processing) to the list of service providers, and note that we
   keep billing event records for support and refunds.

## Notes
- Sandbox purchases also grant Premium (App Review and TestFlight testers use sandbox).
- Deleting an account doesn't cancel an Apple subscription; the delete dialog
  tells paying users to cancel first.
- `subscription_events` keeps every billing event for support/refunds; it's
  readable only with the service role.
