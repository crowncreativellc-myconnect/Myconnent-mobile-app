import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { TrustTier } from '../types';

// ─── cn() — class name helper (NativeWind compatible) ────────────────────────

type ClassValue = string | boolean | null | undefined;

export function cn(...classes: ClassValue[]): string {
  return classes.filter(Boolean).join(' ');
}

// ─── Date & Time Formatters ───────────────────────────────────────────────────

export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

// ─── Number Formatters ────────────────────────────────────────────────────────

export function formatPoints(points: number): string {
  if (points >= 1_000) {
    return `${(points / 1_000).toFixed(1)}K`;
  }
  return points.toString();
}

export function formatTrustScore(score: number): string {
  return score.toFixed(0);
}

export function formatCompletionRate(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

// ─── Trust Tier Helpers ───────────────────────────────────────────────────────

// Brand palette (src/theme). Used for tier rings and outline badges.
// Founding is also teal, but its badge is a solid teal pill (see TrustBadge)
// so it reads as the top tier.
export const TRUST_TIER_COLORS: Record<TrustTier, string> = {
  Member: '#8A97B0',      // slate
  Connector: '#9CC0FF',   // brand link blue
  Trusted: '#5EE0C1',     // brand teal
  Founding: '#5EE0C1',    // brand teal (solid badge)
};

export const TRUST_TIER_ORDER: Record<TrustTier, number> = {
  Member: 0,
  Connector: 1,
  Trusted: 2,
  Founding: 3,
};

export function getTierColor(tier: TrustTier): string {
  return TRUST_TIER_COLORS[tier];
}

// ─── Skill Tag Helpers ────────────────────────────────────────────────────────

export function formatSkillTag(tag: string): string {
  return tag
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// ─── Urgency Labels ───────────────────────────────────────────────────────────

export const URGENCY_LABELS = {
  routine: 'Routine',
  urgent: 'Urgent',
  asap: 'ASAP',
} as const;

export const URGENCY_COLORS = {
  routine: '#10B981',
  urgent: '#F59E0B',
  asap: '#EF4444',
} as const;

// ─── Avatar Initials ──────────────────────────────────────────────────────────

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]?.charAt(0).toUpperCase() ?? '?';
  return `${parts[0]?.charAt(0)}${parts[parts.length - 1]?.charAt(0)}`.toUpperCase();
}

// ─── Animation Configs ────────────────────────────────────────────────────────

export const SPRING_CONFIG = {
  tension: 100,
  friction: 8,
  useNativeDriver: true,
} as const;

export const FADE_CONFIG = {
  duration: 200,
  useNativeDriver: true,
} as const;

export const SLIDE_CONFIG = {
  duration: 300,
  useNativeDriver: true,
} as const;

// ─── Reduce Motion Hook ───────────────────────────────────────────────────────

export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setReduceMotion)
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);
  return reduceMotion;
}

// ─── Debounce ─────────────────────────────────────────────────────────────────

export function debounce<T extends (...args: Parameters<T>) => void>(
  fn: T,
  delay: number,
): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: Parameters<T>): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}
