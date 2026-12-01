import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  Text,
  ActivityIndicator,
  View,
  Animated,
  AccessibilityInfo,
  type PressableProps,
  type GestureResponderEvent,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../hooks/useTheme';
import { fonts } from '../theme';
import { TextLink } from './TextLink';

/**
 * primary   — teal fill, navy text
 * secondary — soft teal tint, 2px border (teal on dark screens, navy on light)
 * danger    — red fill, white text (destructive actions)
 * link      — text link (same as <TextLink>)
 * ghost     — legacy alias for `link`
 */
type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'link' | 'ghost';
/**
 * md / lg — standard 56-tall button (full width by default)
 * sm      — compact 36-tall button for actions inside list rows and cards
 */
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  /** Defaults to true for md/lg, false for sm. */
  fullWidth?: boolean;
  haptic?: boolean;
  /** NativeWind classes for the outer wrapper (margins). */
  className?: string;
}

const DANGER_FILL = '#DC2626'; // white text ≥ 4.5:1

const SIZES = {
  sm: { height: 36, paddingHorizontal: 14, fontSize: 15, radius: 12, border: 1.5 },
  md: { height: 56, paddingHorizontal: 24, fontSize: 18, radius: 16, border: 2 },
  lg: { height: 56, paddingHorizontal: 24, fontSize: 18, radius: 16, border: 2 },
} as const;

export function Button({
  label,
  variant = 'primary',
  size = 'lg',
  isLoading = false,
  leftIcon,
  rightIcon,
  fullWidth,
  haptic = true,
  disabled,
  className,
  onPress,
  ...rest
}: ButtonProps) {
  const { colors } = useTheme();
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  if (variant === 'link' || variant === 'ghost') {
    return (
      <TextLink
        label={label}
        onPress={onPress ?? undefined}
        disabled={disabled || isLoading}
        className={className}
        accessibilityLabel={rest.accessibilityLabel}
      />
    );
  }

  const dims = SIZES[size];
  const isFullWidth = fullWidth ?? size !== 'sm';
  const isDisabled = !!disabled || isLoading;
  const showDisabledStyle = !!disabled && !isLoading;

  const palette = showDisabledStyle
    ? { fill: colors.buttonDisabledFill, text: colors.buttonDisabledText, border: colors.buttonDisabledFill }
    : variant === 'secondary'
      ? { fill: colors.accentSoft, text: colors.buttonSecondaryText, border: colors.buttonSecondaryBorder }
      : variant === 'danger'
        ? { fill: DANGER_FILL, text: '#FFFFFF', border: DANGER_FILL }
        : { fill: colors.buttonPrimaryFill, text: colors.buttonPrimaryText, border: colors.buttonPrimaryFill };

  const animateTo = (toValue: number) => {
    if (reduceMotion) return;
    Animated.spring(scaleAnim, { toValue, tension: 100, friction: 8, useNativeDriver: true }).start();
  };

  const handlePress = (e: GestureResponderEvent) => {
    if (haptic && !isDisabled) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    onPress?.(e);
  };

  return (
    <Animated.View
      className={className}
      style={[{ transform: [{ scale: scaleAnim }] }, isFullWidth ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' }]}
    >
      <Pressable
        disabled={isDisabled}
        onPressIn={() => {
          if (isDisabled) return;
          setPressed(true);
          animateTo(0.97);
        }}
        onPressOut={() => {
          setPressed(false);
          animateTo(1);
        }}
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: isDisabled, busy: isLoading }}
        hitSlop={size === 'sm' ? 4 : 0}
        {...rest}
      >
        {/* The visual box is a plain View, not the Pressable's style: NativeWind's
            Pressable wrapper can drop Pressable styles, which rendered buttons as
            bare text (navy-on-navy, i.e. invisible, in dark mode). */}
        <View
          style={{
            height: dims.height,
            paddingHorizontal: dims.paddingHorizontal,
            borderRadius: dims.radius,
            borderWidth: dims.border,
            borderColor: palette.border,
            backgroundColor: palette.fill,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed && !isDisabled ? 0.88 : 1,
          }}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color={palette.text} />
          ) : (
            <>
              {leftIcon && <View style={{ marginRight: 8 }}>{leftIcon}</View>}
              <Text
                numberOfLines={1}
                style={{ color: palette.text, fontSize: dims.fontSize, fontFamily: fonts.bodySemiBold }}
              >
                {label}
              </Text>
              {rightIcon && <View style={{ marginLeft: 8 }}>{rightIcon}</View>}
            </>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}
