import { useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { PurchasesPackage } from 'react-native-purchases';
import { Button } from '../../src/components/Button';
import { Card } from '../../src/components/Card';
import { TextLink } from '../../src/components/TextLink';
import { useSubscription } from '../../src/hooks/useSubscription';
import { useTheme } from '../../src/hooks/useTheme';
import { LINKS } from '../../src/lib/links';
import { annualSavingsPercent, introLine, periodLabel, priceLine } from '../../src/lib/planDisplay';
import { premiumBenefits, TIER_LABELS } from '../../src/constants/plans';

/**
 * Upgrade / manage subscription. Only reachable from Settings while
 * subscriptions are enabled (FEATURE_FLAGS.PREMIUM_SUBSCRIPTIONS + a
 * RevenueCat key). Plans and prices come from the store via RevenueCat.
 *
 * Includes everything App Store Guideline 3.1.2 asks a subscription screen to
 * show: plan name, length, price, renewal terms, Restore Purchases, and links
 * to the Terms of Use and Privacy Policy.
 */
export default function UpgradeScreen() {
  const { colors } = useTheme();
  const sub = useSubscription({ loadOffering: true });
  const benefits = useMemo(() => premiumBenefits(), []);

  const packages = useMemo(() => {
    const o = sub.offering;
    if (!o) return [] as PurchasesPackage[];
    // Annual first (best value), then monthly, then anything else.
    const ordered = [o.annual, o.monthly, ...o.availablePackages].filter(Boolean) as PurchasesPackage[];
    return ordered.filter((p, i) => ordered.findIndex((q) => q.identifier === p.identifier) === i);
  }, [sub.offering]);

  // Defaults to the first package (annual) until the user picks one.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = packages.find((p) => p.identifier === selectedId) ?? packages[0] ?? null;

  const savings =
    sub.offering?.monthly && sub.offering?.annual
      ? annualSavingsPercent(sub.offering.monthly.product.price, sub.offering.annual.product.price)
      : null;

  const handlePurchase = async () => {
    if (!selected) return;
    const result = await sub.purchase(selected);
    if (result.status === 'success') {
      Alert.alert('Welcome to Premium', 'Thanks for supporting MyKonnect!', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } else if (result.status === 'error') {
      Alert.alert('Purchase not completed', result.message);
    }
  };

  const handleRestore = async () => {
    const result = await sub.restore();
    if ('error' in result) {
      Alert.alert('Couldn\'t restore', result.error);
    } else if (result.restored) {
      Alert.alert('Purchases restored', 'Your Premium plan is active again.');
    } else {
      Alert.alert('Nothing to restore', 'We didn\'t find an active subscription for this Apple ID.');
    }
  };

  const openLink = (url: string | null | undefined) => {
    if (url) void WebBrowser.openBrowserAsync(url);
  };

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 20 }}>
      <View style={{ marginRight: 16 }}>
        <TextLink label="← Back" accessibilityLabel="Back" align="left" onPress={() => router.back()} />
      </View>
      <Text style={{ color: colors.textPrimary, fontSize: 24, fontFamily: 'SpaceGrotesk-Bold' }}>
        {sub.isPaid ? 'Your plan' : 'MyKonnect Premium'}
      </Text>
    </View>
  );

  // ── Already subscribed: show the plan and how to manage it ────────────────
  if (sub.isPaid) {
    const renews = sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString() : null;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}>
          {header}
          <Card variant="bordered" glow="gold">
            <Text style={{ color: colors.goldText, fontSize: 20, fontFamily: 'SpaceGrotesk-Bold' }}>
              ✦ {TIER_LABELS[sub.tier]}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 15, marginTop: 6, lineHeight: 22 }}>
              {renews ? `Renews or ends on ${renews}.` : 'Your plan doesn\'t expire.'} You can change or cancel it in
              your App Store account settings.
            </Text>
          </Card>
          <View style={{ marginTop: 24 }}>
            <Button label="Manage Subscription" onPress={() => void sub.manage()} fullWidth size="lg" />
          </View>
          <View style={{ marginTop: 16 }}>
            <TextLink label="Restore Purchases" onPress={handleRestore} disabled={sub.isBusy} />
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Paywall ───────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 }}>
        {header}

        <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginBottom: 20 }}>
          Get more from your network. Your circle and invites always stay free.
        </Text>

        <View style={{ gap: 14, marginBottom: 24 }}>
          {benefits.map((b) => (
            <View key={b.title} style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <Text style={{ fontSize: 20, width: 32, color: colors.goldText }} accessibilityElementsHidden>
                {b.icon}
              </Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.textPrimary, fontSize: 16, fontFamily: 'Inter-SemiBold' }}>{b.title}</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 2 }}>{b.detail}</Text>
              </View>
            </View>
          ))}
        </View>

        {sub.isLoadingOffering ? (
          <ActivityIndicator color={colors.accentText} style={{ marginVertical: 24 }} />
        ) : packages.length === 0 ? (
          <Card variant="bordered">
            <Text style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22 }}>
              {sub.offeringError ?? 'Plans aren\'t available right now. Please try again later.'}
            </Text>
            <View style={{ marginTop: 12 }}>
              <TextLink label="Try again" onPress={() => void sub.reloadOffering()} />
            </View>
          </Card>
        ) : (
          <View style={{ gap: 12 }}>
            {packages.map((pkg) => {
              const isSelected = pkg.identifier === selected?.identifier;
              const period = periodLabel(pkg.product.subscriptionPeriod);
              const intro = introLine(pkg.product);
              const isAnnual = pkg.packageType === 'ANNUAL';
              return (
                <Pressable
                  key={pkg.identifier}
                  onPress={() => setSelectedId(pkg.identifier)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  style={{
                    borderRadius: 16,
                    borderWidth: 2,
                    borderColor: isSelected ? colors.accentText : colors.border,
                    backgroundColor: isSelected ? colors.accentSoft : colors.bgCard,
                    padding: 16,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ flex: 1, color: colors.textPrimary, fontSize: 17, fontFamily: 'Inter-SemiBold' }}>
                      {period === 'year' ? 'Annual' : period === 'month' ? 'Monthly' : pkg.product.title}
                    </Text>
                    {isAnnual && savings && (
                      <View style={{ backgroundColor: colors.goldTrack, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                        <Text style={{ color: colors.goldText, fontSize: 12, fontFamily: 'Inter-SemiBold' }}>Save {savings}%</Text>
                      </View>
                    )}
                  </View>
                  <Text style={{ color: colors.textPrimary, fontSize: 15, marginTop: 4 }}>{priceLine(pkg.product)}</Text>
                  {isAnnual && pkg.product.pricePerMonthString && (
                    <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>
                      Just {pkg.product.pricePerMonthString} / month
                    </Text>
                  )}
                  {intro && <Text style={{ color: colors.accentText, fontSize: 13, marginTop: 4 }}>{intro}</Text>}
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={{ marginTop: 24 }}>
          <Button
            label={selected?.product.introPrice?.price === 0 ? 'Start Free Trial' : 'Subscribe'}
            onPress={handlePurchase}
            isLoading={sub.isBusy}
            disabled={!selected || sub.isBusy}
            fullWidth
            size="lg"
          />
        </View>

        <View style={{ marginTop: 16 }}>
          <TextLink label="Restore Purchases" onPress={handleRestore} disabled={sub.isBusy} />
        </View>

        <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18, marginTop: 20 }}>
          Payment is charged to your Apple ID when you confirm. Your subscription renews automatically at the same
          price and period unless you cancel at least 24 hours before the current period ends. Any unused part of a
          free trial ends when you subscribe. Manage or cancel anytime in your App Store account settings.
        </Text>

        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 12 }}>
          {LINKS.terms && <TextLink label="Terms of Use" onPress={() => openLink(LINKS.terms)} />}
          {LINKS.privacyPolicy && <TextLink label="Privacy Policy" onPress={() => openLink(LINKS.privacyPolicy)} />}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
