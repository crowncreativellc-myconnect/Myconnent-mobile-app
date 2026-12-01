# mykonnect-app.com

Static site, hosted on Vercel (project root directory: `website/`, framework preset **Other**, no build step).

| Path | File |
|---|---|
| `/` | `index.html` |
| `/invite/<token or code>` | `invite.html` (rewrite in `vercel.json`) |
| `/privacy`, `/terms`, `/support` | `privacy.html`, `terms.html`, `support.html` |
| `/.well-known/apple-app-site-association` | Universal Links for `/invite/*` |

## Config

`assets/config.js` holds public values only: the Supabase URL and anon key (the same public key shipped in the app), the app download link and the support email.

- **`appDownloadUrl`**: set to the TestFlight public link (later the App Store URL). While empty, "Get the app" buttons become "Request beta access" emails.

## Universal Links

`.well-known/apple-app-site-association` must contain the real Apple Team ID in place of `APPLE_TEAM_ID` (App Store Connect / developer.apple.com → Membership). Apple fetches it from `https://mykonnect-app.com` only, with no redirects, so `www` should redirect to the apex domain in Vercel's domain settings.

The app side is `ios.associatedDomains` in `app.json`. Invite links switch to `https://mykonnect-app.com/invite/<token>` when `EXPO_PUBLIC_INVITE_LINK_BASE` (app) and the `INVITE_LINK_BASE` function secret (emails) are set to `https://mykonnect-app.com/invite`.

## Legal pages

`privacy.html` and `terms.html` are drafts written from what the app actually does. Have a lawyer review them before public launch.
