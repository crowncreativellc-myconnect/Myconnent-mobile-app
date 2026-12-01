import Svg, { Circle } from 'react-native-svg';
import { useNavIconColor } from './iconPalette';

interface ShoutIconProps {
  size?: number;
  active?: boolean;
  /** Force a colour (e.g. navy on the teal floating Konnect button). */
  color?: string;
}

/**
 * Konnect icon — two interlocking rings, from
 * assets/icons/nav/mykonnect-icon-konnect.svg. Used for the Konnect tab, the
 * floating Konnect button on Home and the Broadcast screen.
 * (Kept under the ShoutIcon name so existing imports keep working.)
 */
export function ShoutIcon({ size = 28, active = false, color }: ShoutIconProps) {
  const c = useNavIconColor(active, color);
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={c}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Circle cx={9} cy={12} r={5.75} />
      <Circle cx={15} cy={12} r={5.75} />
    </Svg>
  );
}
