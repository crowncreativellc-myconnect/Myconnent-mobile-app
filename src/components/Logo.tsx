import { View, Text } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '../hooks/useTheme';
import { brand } from '../theme';
import { WORDMARK_PATH } from './logoPaths';

// Brand source: assets/brand/mykonnect-logo-on-{dark,light}.svg and
// mykonnect-mark.svg. Two interlocking rings: teal always, the second ring
// and the wordmark are white on dark screens and navy on light screens.

/** Ring geometry in the brand logo's 1023×208 space (r 56, stroke 16). */
const RING_R = 56;
const RING_STROKE = 16;
const TEAL_CX = 80;
const SECOND_CX = 128;
const RING_CY = 104;

// Cropped to the rings incl. stroke: x 16→192, y 40→168.
const MARK_VIEWBOX = { x: 16, y: 40, w: 176, h: 128 };
// Rings + wordmark: x 16→1010, y 40→180.
const LOCKUP_VIEWBOX = { x: 16, y: 40, w: 994, h: 140 };

function useInk() {
  const { colors } = useTheme();
  return colors.isDark ? brand.white : brand.navy;
}

function Rings({ ink }: { ink: string }) {
  return (
    <>
      <Circle cx={TEAL_CX} cy={RING_CY} r={RING_R} fill="none" stroke={brand.teal} strokeWidth={RING_STROKE} />
      <Circle cx={SECOND_CX} cy={RING_CY} r={RING_R} fill="none" stroke={ink} strokeWidth={RING_STROKE} />
    </>
  );
}

interface LogoMarkProps {
  /** Width in points; height follows the mark's aspect ratio. */
  size?: number;
}

/** The two-ring mark on its own. */
export function LogoMark({ size = 40 }: LogoMarkProps) {
  const ink = useInk();
  const { x, y, w, h } = MARK_VIEWBOX;
  return (
    <Svg width={size} height={(size * h) / w} viewBox={`${x} ${y} ${w} ${h}`} accessibilityLabel="MyKonnect">
      <Rings ink={ink} />
    </Svg>
  );
}

interface LogoProps {
  /** 'full' = lockup + tagline, 'compact' = rings + wordmark, 'mark' = rings only */
  variant?: 'full' | 'compact' | 'mark';
  size?: 'sm' | 'md' | 'lg';
}

/** Lockup height in points per size. */
const HEIGHTS = { sm: 24, md: 32, lg: 44 } as const;

export function Logo({ variant = 'compact', size = 'md' }: LogoProps) {
  const ink = useInk();
  const { colors } = useTheme();
  const height = HEIGHTS[size];

  if (variant === 'mark') {
    return <LogoMark size={(height * MARK_VIEWBOX.w) / MARK_VIEWBOX.h} />;
  }

  const { x, y, w, h } = LOCKUP_VIEWBOX;
  return (
    <View style={{ alignItems: 'center', gap: 10 }} accessible accessibilityRole="image" accessibilityLabel="MyKonnect">
      <Svg width={(height * w) / h} height={height} viewBox={`${x} ${y} ${w} ${h}`}>
        <Rings ink={ink} />
        <Path d={WORDMARK_PATH} fill={ink} />
      </Svg>
      {variant === 'full' && (
        <Text
          style={{
            fontSize: 11,
            fontFamily: 'Inter-Medium',
            color: colors.textSecondary,
            letterSpacing: 2,
            textTransform: 'uppercase',
            textAlign: 'center',
          }}
        >
          Hired through a friend, not a stranger
        </Text>
      )}
    </View>
  );
}
