import { Pressable, Text, type GestureResponderEvent, type TextStyle } from 'react-native';
import { useTheme } from '../hooks/useTheme';
import { fonts } from '../theme';

interface TextLinkProps {
  label: string;
  onPress?: ((e: GestureResponderEvent) => void) | null;
  disabled?: boolean;
  /** 'center' (default) for standalone links, 'left' for inline/back links. */
  align?: 'center' | 'left' | 'right';
  /** Smaller text for links inside dense UI (cards, form hints). */
  size?: 'md' | 'sm';
  className?: string;
  accessibilityLabel?: string;
  accessibilityRole?: 'link' | 'button';
}

/**
 * Text link: Inter Medium 16, link colour (#9CC0FF on dark, a darker blue on
 * light screens for contrast), white/navy while pressed, ≥44pt tap area.
 */
export function TextLink({
  label,
  onPress,
  disabled,
  align = 'center',
  size = 'md',
  className,
  accessibilityLabel,
  accessibilityRole = 'button',
}: TextLinkProps) {
  const { colors } = useTheme();
  const alignSelf = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  const textAlign: TextStyle['textAlign'] = align;

  return (
    <Pressable
      onPress={onPress ?? undefined}
      disabled={disabled}
      className={className}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={{ left: 8, right: 8 }}
      style={{ minHeight: 44, justifyContent: 'center', alignSelf, opacity: disabled ? 0.5 : 1 }}
    >
      {({ pressed }) => (
        <Text
          style={{
            color: pressed ? colors.linkPressed : colors.link,
            fontFamily: fonts.bodyMedium,
            fontSize: size === 'sm' ? 14 : 16,
            textAlign,
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
