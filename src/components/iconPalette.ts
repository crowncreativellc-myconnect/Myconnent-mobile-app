import { useTheme } from '../hooks/useTheme';
import { brand } from '../theme';

/**
 * Colour for the single-colour navigation icons (assets/icons/nav):
 *   active   → teal on dark screens, navy on light screens (thin teal lines
 *              don't read on white)
 *   inactive → secondary grey on dark, muted grey on light (both ≥ 3:1)
 * `override` forces a colour, e.g. navy on the teal floating Konnect button.
 */
export function useNavIconColor(active: boolean, override?: string): string {
  const { colors } = useTheme();
  if (override) return override;
  // Inactive: #8892B0 on the dark tab bar (~5:1); #4A5578 there was only ~2.3:1.
  if (!active) return colors.isDark ? colors.textSecondary : colors.textMuted;
  return colors.isDark ? brand.teal : brand.navy;
}
