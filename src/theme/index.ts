export interface ThemeColors {
  bg: string;
  bgCard: string;
  bgElevated: string;
  border: string;
  borderGlass: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  tabBar: string;
  tabBarBorder: string;
  glassSurface: string;
  glassBorder: string;
  glassHighlight: string;
  gradientBg: readonly [string, string, string];
  gradientCard: readonly [string, string];
  gradientElevated: readonly [string, string];
  gradientIdentity: readonly [string, string];
  gradientGold: readonly [string, string, string];
  goldText: string;
  goldSubText: string;
  goldTrack: string;
  // ─── Buttons & links (theme-aware; see brand tokens below) ────────────────
  buttonPrimaryFill: string;
  buttonPrimaryText: string;
  buttonSecondaryBorder: string;
  buttonSecondaryText: string;
  buttonDisabledFill: string;
  buttonDisabledText: string;
  link: string;
  linkPressed: string;
  // ─── Accent (chips, pills, highlights) ────────────────────────────────────
  /** Teal on dark; a darker teal on light screens (teal text is unreadable on white). */
  accentText: string;
  accentSoft: string;
  accentBorder: string;
  isDark: boolean;
  statusBar: 'light' | 'dark';
}

// ─── Brand tokens ─────────────────────────────────────────────────────────────
// Source: assets/brand/mykonnect-button-styles.svg.
// Teal is light: use it for fills and the logo rings, never for text or thin
// lines on light backgrounds.
export const brand = {
  navy: '#0B1630',
  teal: '#5EE0C1',
  link: '#9CC0FF',
  disabledFill: '#26395E',
  disabledText: '#8A97B0',
  white: '#FFFFFF',
  /** Link colour for light screens — #9CC0FF on white is only ~1.9:1. */
  linkOnLight: '#2F5BB7',
  /** Teal for text on light screens (~5:1 on white). */
  tealOnLight: '#0B7A63',
} as const;

// ─── Fonts ────────────────────────────────────────────────────────────────────
// Names registered with useFonts() in app/_layout.tsx.
export const fonts = {
  heading: 'SpaceGrotesk-Bold',
  body: 'Inter',
  bodyMedium: 'Inter-Medium',
  bodySemiBold: 'Inter-SemiBold',
  bodyBold: 'Inter-Bold',
} as const;

export const darkColors: ThemeColors = {
  bg: '#0F1628',
  bgCard: '#1A2040',
  bgElevated: '#1D2545',
  border: '#2A3060',
  borderGlass: 'rgba(255,255,255,0.08)',
  textPrimary: '#F1F5FF',
  textSecondary: '#8892B0',
  textMuted: '#4A5578',
  tabBar: '#141832',
  tabBarBorder: '#2A3060',
  glassSurface: 'rgba(255,255,255,0.04)',
  glassBorder: 'rgba(255,255,255,0.08)',
  glassHighlight: 'rgba(255,255,255,0.12)',
  gradientBg: ['#07091A', '#0F1628', '#0F1535'],
  gradientCard: ['#1D2545', '#141832'],
  gradientElevated: ['#1E2447', '#141832'],
  gradientIdentity: ['#1A2347', '#0F1535'],
  gradientGold: ['#1A1508', '#2A2010', '#1A1508'],
  goldText: '#F6C90E',
  goldSubText: 'rgba(246,201,14,0.7)',
  goldTrack: 'rgba(255,255,255,0.10)',
  buttonPrimaryFill: brand.teal,
  buttonPrimaryText: brand.navy,
  buttonSecondaryBorder: brand.teal,
  buttonSecondaryText: brand.white,
  buttonDisabledFill: brand.disabledFill,
  buttonDisabledText: brand.disabledText,
  link: brand.link,
  linkPressed: brand.white,
  accentText: brand.teal,
  accentSoft: 'rgba(94,224,193,0.12)',
  accentBorder: 'rgba(94,224,193,0.35)',
  isDark: true,
  statusBar: 'light',
};

export const lightColors: ThemeColors = {
  bg: '#F4F6FF',
  bgCard: '#FFFFFF',
  bgElevated: '#EEF1FF',
  border: '#D4DAFF',
  borderGlass: 'rgba(10,14,39,0.08)',
  textPrimary: '#0A0E27',
  textSecondary: '#3A4370',
  textMuted: '#6B7CA4',
  tabBar: '#FFFFFF',
  tabBarBorder: '#E4E8FF',
  glassSurface: 'rgba(10,14,39,0.02)',
  glassBorder: 'rgba(10,14,39,0.07)',
  glassHighlight: 'rgba(10,14,39,0.04)',
  gradientBg: ['#EEF1FF', '#F4F6FF', '#F8F9FF'],
  gradientCard: ['#FFFFFF', '#F0F3FF'],
  gradientElevated: ['#FFFFFF', '#EEF1FF'],
  gradientIdentity: ['#EEF1FF', '#E4EAFF'],
  gradientGold: ['#FFFBEB', '#FEF3C7', '#FFFBEB'],
  goldText: '#92400E',
  goldSubText: 'rgba(146,64,14,0.75)',
  goldTrack: 'rgba(146,64,14,0.15)',
  buttonPrimaryFill: brand.teal,
  buttonPrimaryText: brand.navy,
  // A 2px teal line / white text disappears on light screens — use navy.
  buttonSecondaryBorder: brand.navy,
  buttonSecondaryText: brand.navy,
  buttonDisabledFill: brand.disabledFill,
  buttonDisabledText: brand.disabledText,
  link: brand.linkOnLight,
  linkPressed: brand.navy,
  accentText: brand.tealOnLight,
  accentSoft: 'rgba(94,224,193,0.16)',
  accentBorder: 'rgba(11,122,99,0.30)',
  isDark: false,
  statusBar: 'dark',
};

// ─── Tailwind colour variables ────────────────────────────────────────────────
// The `surface-*` and `text-*` Tailwind classes read these CSS variables (see
// tailwind.config.js), so screens styled with classNames follow light/dark
// mode like the ones using useTheme(). Values are "R G B" so opacity modifiers
// such as bg-surface/80 keep working. Dark keeps the original Tailwind palette.

function rgbChannels(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

export const tailwindColorVars = {
  dark: {
    '--surface': rgbChannels('#0A0E27'),
    '--surface-card': rgbChannels('#141832'),
    '--surface-elevated': rgbChannels('#1E2447'),
    '--surface-border': rgbChannels('#2A3060'),
    '--text-primary': rgbChannels('#F1F5FF'),
    '--text-secondary': rgbChannels('#8892B0'),
    '--text-muted': rgbChannels('#4A5578'),
  },
  light: {
    '--surface': rgbChannels(lightColors.bg),
    '--surface-card': rgbChannels(lightColors.bgCard),
    '--surface-elevated': rgbChannels(lightColors.bgElevated),
    '--surface-border': rgbChannels(lightColors.border),
    '--text-primary': rgbChannels(lightColors.textPrimary),
    '--text-secondary': rgbChannels(lightColors.textSecondary),
    '--text-muted': rgbChannels(lightColors.textMuted),
  },
} as const;
