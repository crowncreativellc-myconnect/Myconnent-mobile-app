import { View, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../hooks/useTheme';

export interface ChecklistItem {
  key: string;
  label: string;
  done: boolean;
  onPress?: () => void;
}

/** "Finish setting up" card on Home. Hidden by the caller once all items are done. */
export function SetupChecklist({ items }: { items: ChecklistItem[] }) {
  const { colors } = useTheme();
  const doneCount = items.filter((i) => i.done).length;

  return (
    <View style={{ backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 8 }}>
        <Text accessibilityRole="header" style={{ flexShrink: 1, color: colors.textPrimary, fontFamily: 'SpaceGrotesk-Bold', fontSize: 18 }}>
          Finish setting up
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
          {doneCount} of {items.length}
        </Text>
      </View>
      {items.map((item) => (
        <TouchableOpacity
          key={item.key}
          onPress={item.onPress}
          disabled={item.done || !item.onPress}
          accessibilityRole="button"
          accessibilityState={{ checked: item.done }}
          style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              borderWidth: 2,
              borderColor: item.done ? colors.buttonPrimaryFill : colors.border,
              backgroundColor: item.done ? colors.buttonPrimaryFill : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 12,
            }}
          >
            {item.done && <Text style={{ color: colors.buttonPrimaryText, fontSize: 12, fontFamily: 'Inter-Bold' }}>✓</Text>}
          </View>
          <Text
            style={{
              flex: 1,
              color: item.done ? colors.textMuted : colors.textPrimary,
              fontSize: 14,
              textDecorationLine: item.done ? 'line-through' : 'none',
            }}
          >
            {item.label}
          </Text>
          {!item.done && item.onPress && <Text style={{ color: '#4F6EF7', fontSize: 16 }}>›</Text>}
        </TouchableOpacity>
      ))}
    </View>
  );
}
