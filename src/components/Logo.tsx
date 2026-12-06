import { View, Text } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { useTheme } from '../hooks/useTheme';
import {
  BUBBLE_LEFT_PATH,
  BUBBLE_RIGHT_PATH,
  WORD_MY_PATH,
  WORD_KONNECT_PATH,
} from './logoPaths';

// Brand source: MyKonnect-Brand-Kit/logo/svg ("Talk & Shake"). Two
// overlapping speech bubbles, blue and teal, with the MyKonnect wordmark.
// Light screens use the colour version; dark screens use the kit's
// "for dark backgrounds" version (lighter bubbles, white wordmark).

export const LOGO_COLORS = {
  light: { left: '#2563EB', right: '#0D9488', ink: '#0F172A' },
  dark: { left: '#60A5FA', right: '#2DD4BF', ink: '#FFFFFF' },
} as const;

/** Bubbles in their 120×120 space, cropped to the strokes (stroke 9). */
const MARK_VIEWBOX = { x: 9, y: 13, w: 102, h: 94 };
/** Bubbles + wordmark in the wordmark's 537×120 space, cropped to the artwork. */
const LOCKUP_VIEWBOX = { x: 15, y: 19, w: 508, h: 82 };

function useLogoColors() {
  const { isDark } = useTheme();
  return isDark ? LOGO_COLORS.dark : LOGO_COLORS.light;
}

function Bubbles({ left, right }: { left: string; right: string }) {
  return (
    <>
      <Path d={BUBBLE_LEFT_PATH} stroke={left} />
      <Path d={BUBBLE_RIGHT_PATH} stroke={right} />
    </>
  );
}

const STROKE = {
  fill: 'none',
  strokeWidth: 9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

interface LogoMarkProps {
  /** Width in points; height follows the mark's aspect ratio. */
  size?: number;
}

/** The two-bubble mark on its own. */
export function LogoMark({ size = 40 }: LogoMarkProps) {
  const c = useLogoColors();
  const { x, y, w, h } = MARK_VIEWBOX;
  return (
    <Svg width={size} height={(size * h) / w} viewBox={`${x} ${y} ${w} ${h}`} accessibilityLabel="MyKonnect">
      <G {...STROKE}>
        <Bubbles left={c.left} right={c.right} />
      </G>
    </Svg>
  );
}

interface LogoProps {
  /** 'full' = lockup + tagline, 'compact' = bubbles + wordmark, 'mark' = bubbles only */
  variant?: 'full' | 'compact' | 'mark';
  size?: 'sm' | 'md' | 'lg';
}

/** Lockup height in points per size. */
const HEIGHTS = { sm: 24, md: 32, lg: 44 } as const;

export function Logo({ variant = 'compact', size = 'md' }: LogoProps) {
  const c = useLogoColors();
  const { colors } = useTheme();
  const height = HEIGHTS[size];

  if (variant === 'mark') {
    return <LogoMark size={(height * MARK_VIEWBOX.w) / MARK_VIEWBOX.h} />;
  }

  const { x, y, w, h } = LOCKUP_VIEWBOX;
  return (
    <View style={{ alignItems: 'center', gap: 10 }} accessible accessibilityRole="image" accessibilityLabel="MyKonnect">
      <Svg width={(height * w) / h} height={height} viewBox={`${x} ${y} ${w} ${h}`}>
        <G transform="translate(8 8) scale(0.8666666666666667)" {...STROKE}>
          <Bubbles left={c.left} right={c.right} />
        </G>
        <G fill={c.ink} transform="translate(136 85.2)">
          <Path d={WORD_MY_PATH} />
          <Path d={WORD_KONNECT_PATH} transform="translate(104.9 0)" />
        </G>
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
