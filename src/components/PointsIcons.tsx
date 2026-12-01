import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '../hooks/useTheme';

// "How to earn" icons on the Points screen — drawn from
// assets/icons/points/mykonnect-earn-*.svg (24×24, 2px round strokes, single
// colour). Colour defaults to the theme accent: teal on dark screens, a
// darker teal on light screens.

export type PointsIconType = 'complete_job' | 'strong_review' | 'referral' | 'fast_response' | 'monthly_streak';

interface GlyphProps {
  size?: number;
  color?: string;
}

function useGlyphColor(color?: string): string {
  const { colors } = useTheme();
  return color ?? colors.accentText;
}

function EarnSvg({ size, color, children }: { size: number; color: string; children: React.ReactNode }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </Svg>
  );
}

/** mykonnect-earn-job-complete.svg */
export function CompleteJobIcon({ size = 32, color }: GlyphProps) {
  const c = useGlyphColor(color);
  return (
    <EarnSvg size={size} color={c}>
      <Circle cx={12} cy={12} r={8.5} />
      <Path d="M8.3 12.3l2.6 2.6 4.9-5.4" />
    </EarnSvg>
  );
}

/** mykonnect-earn-strong-review.svg */
export function StrongReviewIcon({ size = 32, color }: GlyphProps) {
  const c = useGlyphColor(color);
  return (
    <EarnSvg size={size} color={c}>
      <Path d="M12 3 L14.06 7.77 L19.23 8.25 L15.33 11.68 L16.47 16.75 L12 14.1 L7.53 16.75 L8.67 11.68 L4.77 8.25 L9.94 7.77z" />
      <Path d="M8 20.5h8" />
    </EarnSvg>
  );
}

/** mykonnect-earn-referral.svg */
export function ReferralIcon({ size = 32, color }: GlyphProps) {
  const c = useGlyphColor(color);
  return (
    <EarnSvg size={size} color={c}>
      <Circle cx={12} cy={5.8} r={2.5} />
      <Circle cx={5.5} cy={17.8} r={2.5} />
      <Circle cx={18.5} cy={17.8} r={2.5} />
      <Path d="M10.2 7.6C8.2 9.6 6.9 12.3 6.1 15.3" />
      <Path d="M13.8 7.6c2 2 3.3 4.7 4.1 7.7" />
    </EarnSvg>
  );
}

/** mykonnect-earn-fast-response.svg */
export function FastResponseIcon({ size = 32, color }: GlyphProps) {
  const c = useGlyphColor(color);
  return (
    <EarnSvg size={size} color={c}>
      <Circle cx={12} cy={13.2} r={7.8} />
      <Path d="M10 2.8h4" />
      <Path d="M12.9 9.2l-2.5 4.1h3.2l-2.5 4.1" />
    </EarnSvg>
  );
}

/** mykonnect-earn-streak.svg */
export function MonthlyStreakIcon({ size = 32, color }: GlyphProps) {
  const c = useGlyphColor(color);
  return (
    <EarnSvg size={size} color={c}>
      <Path d="M12 21.2c-3.7 0-6.2-2.5-6.2-5.8 0-3.3 2.3-5 3.5-7.7.6 1.6 1.4 2.6 2.6 3.1 0-3.2 1.4-5.8 3.5-7.3.3 3.4 4.8 5.8 4.8 11.3 0 3.8-2.7 6.4-6.2 6.4z" />
      <Circle cx={12} cy={16.6} r={1.6} fill={c} stroke="none" />
    </EarnSvg>
  );
}

const ICON_MAP: Record<PointsIconType, React.ComponentType<GlyphProps>> = {
  complete_job: CompleteJobIcon,
  strong_review: StrongReviewIcon,
  referral: ReferralIcon,
  fast_response: FastResponseIcon,
  monthly_streak: MonthlyStreakIcon,
};

interface PointsIconProps {
  type: PointsIconType;
  /** Tile size in points (the icon is drawn at ~55% of it). Without a background, the icon size. */
  size?: number;
  showBackground?: boolean;
}

/** An earn-icon on a soft teal tile (brand accent), as used in "How to earn". */
export function PointsIcon({ type, size = 32, showBackground = true }: PointsIconProps) {
  const { colors } = useTheme();
  const IconComponent = ICON_MAP[type];
  if (!showBackground) {
    return <IconComponent size={size} />;
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.3),
        backgroundColor: colors.accentSoft,
        borderWidth: 1,
        borderColor: colors.accentBorder,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <IconComponent size={Math.round(size * 0.55)} />
    </View>
  );
}
