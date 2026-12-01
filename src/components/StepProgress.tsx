import { View, Text } from 'react-native';
import { useTheme } from '../hooks/useTheme';

interface StepProgressProps {
  step: number;
  total: number;
}

/** "Step 1 of 3" label with a segmented progress bar, used in onboarding. */
export function StepProgress({ step, total }: StepProgressProps) {
  const { colors } = useTheme();
  return (
    <View
      style={{ marginBottom: 24 }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      accessibilityValue={{ min: 0, max: total, now: step }}
    >
      <Text style={{ color: colors.textSecondary, fontSize: 12, fontFamily: 'Inter-SemiBold', marginBottom: 8 }}>
        Step {step} of {total}
      </Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 4,
              borderRadius: 2,
              backgroundColor: i < step ? '#4F6EF7' : colors.border,
            }}
          />
        ))}
      </View>
    </View>
  );
}
