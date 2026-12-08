import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { FREERIDER_SITE_URL } from '@/lib/freerider';
import { useI18n } from '@/providers/locale-provider';

export default function HomeScreen() {
  const { t } = useI18n();
  const theme = useTheme();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <ThemedText type="subtitle">{t('Home')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('Your Hertz Freerider companion.')}
            </ThemedText>
          </View>

          <ThemedView type="backgroundElement" style={styles.hero}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              {t('FREERIDER')}
            </ThemedText>
            <ThemedText type="subtitle">KeRoDi</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.bodyText}>
              {t(
                'Browse available Hertz Freeride routes, filter by pickup and return, and listen for new offers.',
              )}
            </ThemedText>
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">{t('Quick links')}</ThemedText>
            <QuickLink
              label={t('Browse routes')}
              onPress={() => router.push('/freerider')}
            />
            <QuickLink
              label={t('Manage listeners')}
              onPress={() => router.push('/listeners')}
            />
            <QuickLink label={t('Settings')} onPress={() => router.push('/settings')} />
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">{t('Hertz Freerider')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.bodyText}>
              {t(
                'Open the original site to browse all offers and complete a booking.',
              )}
            </ThemedText>
            <ExternalLink href={FREERIDER_SITE_URL} asChild>
              <Pressable
                accessibilityRole="link"
                style={({ pressed }) => [
                  styles.siteButton,
                  { backgroundColor: theme.backgroundSelected },
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold">{t('Open hertzfreerider.se')}</ThemedText>
                <ThemedText type="link" themeColor="textSecondary">
                  ↗
                </ThemedText>
              </Pressable>
            </ExternalLink>
          </ThemedView>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function QuickLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.quickLink, pressed && styles.pressed]}>
      <ThemedText type="small">{label}</ThemedText>
      <ThemedText type="link" themeColor="textSecondary">
        →
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    maxWidth: MaxContentWidth,
  },
  content: {
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  header: {
    paddingTop: Spacing.four,
    gap: Spacing.half,
  },
  hero: {
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: Spacing.four,
  },
  card: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  bodyText: {
    lineHeight: 22,
  },
  quickLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  siteButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: Spacing.five,
  },
  pressed: {
    opacity: 0.7,
  },
});
