import Svg, { G, Path } from 'react-native-svg';
import { useTheme } from '../hooks/useTheme';
import { useNavIconColor } from './iconPalette';
import { LOGO_COLORS } from './Logo';
import { BUBBLE_LEFT_PATH, BUBBLE_RIGHT_PATH } from './logoPaths';

interface ShoutIconProps {
  size?: number;
  active?: boolean;
  /** Force one colour for both bubbles (e.g. white on the blue floating Konnect button). */
  color?: string;
}

// The logo's bubbles (120×120 space, path extent x 14→106, y 18→102) scaled
// into the 24×24 nav-icon grid with a 1pt margin, drawn at the nav icons'
// 2pt stroke. Source: assets/icons/nav/mykonnect-icon-konnect.svg.
const SCALE = 22 / 92;
const OFFSET = 1 - 14 * SCALE;
const STROKE = 2 / SCALE;

/**
 * Konnect icon: the MyKonnect "Talk & Shake" speech bubbles. Used for the
 * Konnect tab, the floating Konnect button on Home and the Broadcast screen.
 * Active: the logo's blue + teal. Inactive: the nav grey. `color` forces one
 * colour. (Kept under the ShoutIcon name so existing imports keep working.)
 */
export function ShoutIcon({ size = 28, active = false, color }: ShoutIconProps) {
  const { isDark } = useTheme();
  const single = useNavIconColor(active, color);
  const brandColors = isDark ? LOGO_COLORS.dark : LOGO_COLORS.light;
  const twoTone = active && !color;
  const left = twoTone ? brandColors.left : single;
  const right = twoTone ? brandColors.right : single;

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityLabel="Konnect">
      <G
        transform={`translate(${OFFSET} ${OFFSET}) scale(${SCALE})`}
        fill="none"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Path d={BUBBLE_LEFT_PATH} stroke={left} />
        <Path d={BUBBLE_RIGHT_PATH} stroke={right} />
      </G>
    </Svg>
  );
}
