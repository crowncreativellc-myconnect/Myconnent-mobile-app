// External pages linked from Settings. Set these per environment in EAS
// (eas env:create) or .env. A row whose link is unset is hidden, so the
// app never shows a button that does nothing.
const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export const LINKS = {
  privacyPolicy: clean(process.env.EXPO_PUBLIC_PRIVACY_URL),
  terms: clean(process.env.EXPO_PUBLIC_TERMS_URL),
  helpCenter: clean(process.env.EXPO_PUBLIC_HELP_URL),
  supportEmail: clean(process.env.EXPO_PUBLIC_SUPPORT_EMAIL),
  /** Where invitees get the app: TestFlight public link in beta, App Store URL later. */
  appDownload: clean(process.env.EXPO_PUBLIC_APP_DOWNLOAD_URL),
  /**
   * Public base for invite links, e.g. https://mykonnect-app.com/invite.
   * Unset → links use the app's own scheme (myconnect:// in builds, exp:// in
   * Expo Go). Set it once the website is live so links work for people who
   * don't have the app yet, and open the app directly (Universal Links) for
   * people who do.
   */
  inviteBase: clean(process.env.EXPO_PUBLIC_INVITE_LINK_BASE)?.replace(/\/+$/, '') ?? null,
} as const;
