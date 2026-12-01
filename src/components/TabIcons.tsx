import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';
import { ShoutIcon } from './ShoutIcon';
import { useNavIconColor } from './iconPalette';

// Navigation icons — drawn from assets/icons/nav/mykonnect-icon-*.svg
// (24×24, 2px round strokes, single colour). Colour comes from
// useNavIconColor: teal when active on dark screens, navy when active on
// light screens (thin teal lines don't read on white), muted grey otherwise.

interface IconProps {
  size?: number;
  active?: boolean;
  /** Force a colour (overrides the active/inactive palette). */
  color?: string;
}

function NavSvg({ size, color, children }: { size: number; color: string; children: React.ReactNode }) {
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

export function HomeIcon({ size = 28, active = false, color }: IconProps) {
  const c = useNavIconColor(active, color);
  return (
    <NavSvg size={size} color={c}>
      <Path d="M4 10.6 12 4.2l8 6.4V18a2 2 0 0 1-2 2h-3.25v-4.5a2.75 2.75 0 0 0-5.5 0V20H6a2 2 0 0 1-2-2z" />
    </NavSvg>
  );
}

export { ShoutIcon };
/** Alias: the Konnect tab icon (two interlocking rings). */
export const KonnectIcon = ShoutIcon;

export function CircleIcon({ size = 28, active = false, color }: IconProps) {
  const c = useNavIconColor(active, color);
  return (
    <NavSvg size={size} color={c}>
      <Circle cx={12} cy={12} r={7.5} />
      <Circle cx={12} cy={12} r={1.9} fill={c} stroke="none" />
      <Circle cx={12} cy={4.5} r={2.1} fill={c} stroke="none" />
      <Circle cx={18.5} cy={15.75} r={2.1} fill={c} stroke="none" />
      <Circle cx={5.5} cy={15.75} r={2.1} fill={c} stroke="none" />
    </NavSvg>
  );
}

export function PointsIcon({ size = 28, active = false, color }: IconProps) {
  const c = useNavIconColor(active, color);
  return (
    <NavSvg size={size} color={c}>
      <Circle cx={12} cy={12} r={8} />
      <Path d="M12 7.6c.45 2.2 1.95 3.7 4.2 4.4-2.25.7-3.75 2.2-4.2 4.4-.45-2.2-1.95-3.7-4.2-4.4 2.25-.7 3.75-2.2 4.2-4.4z" />
    </NavSvg>
  );
}

export function ProfileIcon({ size = 28, active = false, color }: IconProps) {
  const c = useNavIconColor(active, color);
  return (
    <NavSvg size={size} color={c}>
      <Circle cx={12} cy={8.75} r={3.75} />
      <Path d="M5.5 19.5c1.25-3.25 3.75-5 6.5-5s5.25 1.75 6.5 5" />
    </NavSvg>
  );
}

export function ChatsIcon({ size = 28, active = false, color }: IconProps) {
  const c = useNavIconColor(active, color);
  return (
    <NavSvg size={size} color={c}>
      <Path d="M4 11.5c0-4 3.6-7 8-7s8 3 8 7-3.6 7-8 7c-1.05 0-2.05-.16-2.95-.46L5 19.5l1.15-3.35C4.8 14.9 4 13.3 4 11.5z" />
    </NavSvg>
  );
}

type TabName = 'home' | 'shout' | 'circle' | 'chats' | 'points' | 'profile';

interface TabIconProps {
  tab: TabName;
  size?: number;
  active?: boolean;
}

const ICON_MAP: Record<TabName, React.ComponentType<IconProps>> = {
  home: HomeIcon,
  shout: ShoutIcon,
  circle: CircleIcon,
  chats: ChatsIcon,
  points: PointsIcon,
  profile: ProfileIcon,
};

export function TabIcon({ tab, size = 28, active = false }: TabIconProps) {
  const Icon = ICON_MAP[tab];
  return <Icon size={size} active={active} />;
}
