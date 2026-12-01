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
} as const;
