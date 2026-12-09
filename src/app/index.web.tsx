import Head from 'expo-router/head';
import { router } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useColorScheme,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { ExternalLink } from '@/components/external-link';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxWebContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { FREERIDER_SITE_URL } from '@/lib/freerider';
import { useI18n } from '@/providers/locale-provider';

const ACCENT = '#208AEF';
const ACCENT_SOFT = 'rgba(32, 138, 239, 0.12)';
const GREEN = '#22a06b';

export default function HomeWebScreen() {
  const { t } = useI18n();
  const theme = useTheme();
  const scheme = useColorScheme();
  const { width } = useWindowDimensions();
  const showFloatingAlert = width >= 1000;

  return (
    <ThemedView style={styles.page}>
      <Head>
        <title>KeRoDi — {t('Hertz Freerider companion')}</title>
        <meta
          name="description"
          content={t(
            'Browse Hertz Freeride routes, set up background listeners, and book on hertzfreerider.se.',
          )}
        />
      </Head>
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, backgroundGlow(scheme === 'dark')]}
      />

      <ScrollView
        contentContainerStyle={styles.pageContent}
        showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.heroCopy}>
            <View style={styles.eyebrowRow}>
              <View style={styles.eyebrowDot} />
              <ThemedText style={styles.eyebrow}>{t('HERTZ FREERIDER COMPANION')}</ThemedText>
            </View>

            <ThemedText style={styles.heroTitle}>
              {t('Find your next Freeride.')}
            </ThemedText>

            <ThemedText style={[styles.heroText, { color: theme.textSecondary }]}>
              {t(
                'Browse live Hertz Freeride routes, save the trips you want, and get alerted when a match appears.',
              )}
            </ThemedText>

            <View style={styles.ctaRow}>
              <Pressable
                onPress={() => router.push('/freerider')}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
                <ThemedText type="smallBold" style={styles.primaryButtonText}>
                  {t('Browse live routes')}
                </ThemedText>
                <SymbolView
                  name={{ ios: 'arrow.right', web: 'arrow_forward' }}
                  size={16}
                  tintColor="#ffffff"
                />
              </Pressable>

              <ExternalLink href={FREERIDER_SITE_URL} asChild>
                <Pressable
                  accessibilityRole="link"
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    {
                      backgroundColor: theme.backgroundElement,
                      borderColor: theme.backgroundSelected,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <ThemedText type="smallBold">{t('Open hertzfreerider.se')}</ThemedText>
                  <SymbolView
                    name={{ ios: 'arrow.up.right', web: 'open_in_new' }}
                    size={14}
                    tintColor={theme.textSecondary}
                  />
                </Pressable>
              </ExternalLink>
            </View>

            <View style={styles.statsRow}>
              <Stat value={t('Live')} label={t('Hertz route feed')} />
              <Stat value={t('Alerts')} label={t('Saved listeners')} />
              <Stat value={t('Booking')} label={t('On Hertz')} />
            </View>
          </View>

          <RoutePreview showFloatingAlert={showFloatingAlert} />
        </View>

        <View style={styles.sectionHead}>
          <ThemedText style={styles.sectionEyebrow}>{t('BUILT FOR THE HUNT')}</ThemedText>
          <ThemedText style={styles.sectionTitle}>
            {t('One place for routes, listeners, and settings.')}
          </ThemedText>
        </View>

        <View style={styles.featureGrid}>
          <FeatureCard
            icon={{ ios: 'car.fill', web: 'directions_car' }}
            title={t('Live route board')}
            description={t(
              'See current Hertz Freeride offers and narrow them down by pickup and return.',
            )}
            cta={t('Browse routes')}
            onPress={() => router.push('/freerider')}
          />
          <FeatureCard
            icon={{ ios: 'bell.fill', web: 'notifications_active' }}
            title={t('Listeners that work in the background')}
            description={t('Save a FROM/TO pair and let Kerodi watch for matching routes.')}
            cta={t('Manage listeners')}
            onPress={() => router.push('/listeners')}
          />
          <FeatureCard
            icon={{ ios: 'gearshape.fill', web: 'settings' }}
            title={t('Your worker, your settings')}
            description={t(
              'Connect the worker, choose what the route list shows, and inspect traffic.',
            )}
            cta={t('Open settings')}
            onPress={() => router.push('/settings')}
          />
        </View>

        <View
          style={[
            styles.closing,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.backgroundSelected,
            },
          ]}>
          <View style={styles.closingCopy}>
            <ThemedText style={styles.closingTitle}>
              {t('Found the one? Finish it on Hertz.')}
            </ThemedText>
            <ThemedText style={{ color: theme.textSecondary }}>
              {t('Kerodi watches the feed. Hertz handles the booking.')}
            </ThemedText>
          </View>
          <ExternalLink href={FREERIDER_SITE_URL} asChild>
            <Pressable
              accessibilityRole="link"
              style={({ pressed }) => [styles.closingButton, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.primaryButtonText}>
                {t('Open hertzfreerider.se')}
              </ThemedText>
              <SymbolView
                name={{ ios: 'arrow.up.right', web: 'open_in_new' }}
                size={14}
                tintColor="#ffffff"
              />
            </Pressable>
          </ExternalLink>
        </View>

        <View style={[styles.footer, { borderTopColor: theme.backgroundElement }]}>
          <ThemedText type="small" themeColor="textSecondary">
            KeRoDi · {t('Hertz Freerider companion')}
          </ThemedText>
          <ExternalLink href={FREERIDER_SITE_URL} asChild>
            <Pressable style={({ pressed }) => [styles.footerLink, pressed && styles.pressed]}>
              <ThemedText type="link" style={{ color: ACCENT }}>
                {t('Hertz site')}
              </ThemedText>
            </Pressable>
          </ExternalLink>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

function backgroundGlow(isDark: boolean) {
  return {
    backgroundImage: isDark
      ? 'radial-gradient(circle at 12% 0%, rgba(32, 138, 239, 0.20), transparent 38%), radial-gradient(circle at 88% 8%, rgba(121, 80, 255, 0.12), transparent 32%)'
      : 'radial-gradient(circle at 12% 0%, rgba(32, 138, 239, 0.14), transparent 38%), radial-gradient(circle at 88% 8%, rgba(121, 80, 255, 0.08), transparent 32%)',
  } as unknown as ViewStyle;
}

function Stat({ value, label }: { value: string; label: string }) {
  const theme = useTheme();

  return (
    <View style={styles.stat}>
      <ThemedText style={styles.statValue}>{value}</ThemedText>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        {label}
      </ThemedText>
    </View>
  );
}

function FeatureCard({
  icon,
  title,
  description,
  cta,
  onPress,
}: {
  icon: SymbolViewProps['name'];
  title: string;
  description: string;
  cta: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  const [hovered, setHovered] = useState(false);

  return (
    <Pressable
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onPress={onPress}
      style={[
        styles.featureCard,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: hovered ? ACCENT : theme.backgroundSelected,
        },
        hovered && styles.featureCardHover,
      ]}>
      <View style={[styles.featureIcon, { backgroundColor: ACCENT_SOFT }]}>
        <SymbolView name={icon} size={22} tintColor={ACCENT} />
      </View>
      <ThemedText style={styles.featureTitle}>{title}</ThemedText>
      <ThemedText style={[styles.featureText, { color: theme.textSecondary }]}>
        {description}
      </ThemedText>
      <View style={styles.featureCta}>
        <ThemedText type="smallBold" style={{ color: ACCENT }}>
          {cta}
        </ThemedText>
        <SymbolView name={{ ios: 'arrow.right', web: 'arrow_forward' }} size={14} tintColor={ACCENT} />
      </View>
    </Pressable>
  );
}

function RoutePreview({ showFloatingAlert }: { showFloatingAlert: boolean }) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const { t } = useI18n();
  const liveTextColor = scheme === 'dark' ? '#6ee7b7' : '#167a4a';

  return (
    <View style={styles.previewWrap}>
      <View
        style={[
          styles.previewCard,
          styles.previewShadow,
          {
            backgroundColor: theme.background,
            borderColor: theme.backgroundSelected,
          },
        ]}>
        <View style={styles.previewHeader}>
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <ThemedText style={[styles.liveText, { color: liveTextColor }]}>
              {t('EXAMPLE ROUTE')}
            </ThemedText>
          </View>
          <SymbolView
            name={{ ios: 'sparkles', web: 'auto_awesome' }}
            size={18}
            tintColor={ACCENT}
          />
        </View>

        <View style={styles.routeRow}>
          <View style={styles.routePoint}>
            <ThemedText style={[styles.routeLabel, { color: theme.textSecondary }]}>
              {t('FROM')}
            </ThemedText>
            <ThemedText style={styles.city}>{t('Stockholm')}</ThemedText>
          </View>

          <View style={styles.routeTrack}>
            <View style={[styles.routeLine, { backgroundColor: theme.backgroundSelected }]} />
            <SymbolView
              name={{ ios: 'arrow.right', web: 'arrow_forward' }}
              size={16}
              tintColor={ACCENT}
              style={styles.routeArrow}
            />
          </View>

          <View style={styles.routePoint}>
            <ThemedText style={[styles.routeLabel, { color: theme.textSecondary }]}>
              {t('TO')}
            </ThemedText>
            <ThemedText style={styles.city}>{t('Göteborg')}</ThemedText>
          </View>
        </View>

        <View style={styles.chipRow}>
          <Chip label={t('Volvo XC60')} />
          <Chip label={t('~5 h')} />
          <Chip label={t('Today')} />
        </View>

        <View style={[styles.previewDivider, { backgroundColor: theme.backgroundElement }]} />

        <View style={styles.listenerRow}>
          <View style={[styles.listenerIcon, { backgroundColor: ACCENT_SOFT }]}>
            <SymbolView
              name={{ ios: 'bell.fill', web: 'notifications_active' }}
              size={18}
              tintColor={ACCENT}
            />
          </View>
          <View>
            <ThemedText type="smallBold">{t('Listener active')}</ThemedText>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {t('Stockholm → Göteborg')}
            </ThemedText>
          </View>
        </View>
      </View>

      {showFloatingAlert ? (
        <View
          style={[
            styles.floatingAlert,
            styles.previewShadow,
            {
              backgroundColor: theme.background,
              borderColor: theme.backgroundSelected,
            },
          ]}>
          <SymbolView
            name={{ ios: 'checkmark.circle.fill', web: 'check_circle' }}
            size={20}
            tintColor={GREEN}
          />
          <View>
            <ThemedText type="smallBold">{t('New route detected')}</ThemedText>
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {t('Hertz feed · just now')}
            </ThemedText>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Chip({ label }: { label: string }) {
  const theme = useTheme();

  return (
    <View style={[styles.chip, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="small" style={{ color: theme.textSecondary }}>
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  pageContent: {
    width: '100%',
    maxWidth: MaxWebContentWidth,
    alignSelf: 'center',
    gap: Spacing.six,
    paddingHorizontal: Spacing.four,
    paddingTop: 48,
    paddingBottom: Spacing.six,
  },
  hero: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 48,
  },
  heroCopy: {
    flexGrow: 1,
    flexBasis: 420,
    gap: Spacing.three,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  eyebrowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: ACCENT,
  },
  eyebrow: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: 800,
    letterSpacing: 1.5,
    color: ACCENT,
  },
  heroTitle: {
    maxWidth: 650,
    fontSize: 56,
    lineHeight: 60,
    fontWeight: 800,
    letterSpacing: -1.8,
  },
  heroText: {
    maxWidth: 560,
    fontSize: 18,
    lineHeight: 28,
  },
  ctaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: 14,
    paddingHorizontal: Spacing.four,
    borderRadius: 12,
    backgroundColor: ACCENT,
    boxShadow: '0 10px 24px rgba(32, 138, 239, 0.28)',
    cursor: 'pointer',
  },
  primaryButtonText: {
    color: '#ffffff',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: 13,
    paddingHorizontal: Spacing.four,
    borderRadius: 12,
    borderWidth: 1,
    cursor: 'pointer',
  },
  statsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.five,
    marginTop: Spacing.two,
  },
  stat: {
    gap: 1,
  },
  statValue: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 700,
  },
  sectionHead: {
    maxWidth: 700,
    gap: Spacing.two,
  },
  sectionEyebrow: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: 800,
    letterSpacing: 1.5,
    color: ACCENT,
  },
  sectionTitle: {
    fontSize: 36,
    lineHeight: 42,
    fontWeight: 700,
    letterSpacing: -0.8,
  },
  featureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three,
  },
  featureCard: {
    flexGrow: 1,
    flexBasis: 260,
    minWidth: 240,
    minHeight: 230,
    gap: Spacing.two,
    padding: Spacing.four,
    borderRadius: 20,
    borderWidth: 1,
    cursor: 'pointer',
  },
  featureCardHover: {
    transform: [{ translateY: -4 }],
    boxShadow: '0 18px 44px rgba(8, 38, 68, 0.12)',
  },
  featureIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.one,
  },
  featureTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 700,
  },
  featureText: {
    fontSize: 15,
    lineHeight: 23,
  },
  featureCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    marginTop: 'auto',
    paddingTop: Spacing.two,
  },
  previewWrap: {
    width: '100%',
    maxWidth: 470,
    flexGrow: 1,
    flexBasis: 380,
    alignSelf: 'center',
  },
  previewCard: {
    gap: Spacing.three,
    padding: Spacing.four,
    borderRadius: 24,
    borderWidth: 1,
  },
  previewShadow: {
    boxShadow: '0 24px 64px rgba(8, 38, 68, 0.14)',
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: 'rgba(34, 160, 107, 0.12)',
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: GREEN,
  },
  liveText: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: 800,
    letterSpacing: 1,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  routePoint: {
    flex: 1,
    gap: 2,
  },
  routeLabel: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: 700,
    letterSpacing: 1.2,
  },
  city: {
    fontSize: 23,
    lineHeight: 29,
    fontWeight: 700,
    letterSpacing: -0.5,
  },
  routeTrack: {
    width: 52,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeLine: {
    width: 40,
    height: 2,
    borderRadius: 1,
  },
  routeArrow: {
    position: 'absolute',
    right: 0,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  previewDivider: {
    width: '100%',
    height: 1,
  },
  listenerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  listenerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingAlert: {
    position: 'absolute',
    right: -24,
    bottom: 28,
    width: 238,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: 16,
    borderWidth: 1,
  },
  closing: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.four,
    padding: Spacing.five,
    borderRadius: 24,
    borderWidth: 1,
  },
  closingCopy: {
    flexGrow: 1,
    flexBasis: 300,
    gap: Spacing.one,
  },
  closingTitle: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: 700,
    letterSpacing: -0.4,
  },
  closingButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: 13,
    paddingHorizontal: Spacing.four,
    borderRadius: 12,
    backgroundColor: ACCENT,
    cursor: 'pointer',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.four,
    paddingTop: Spacing.four,
    borderTopWidth: 1,
  },
  footerLink: {
    cursor: 'pointer',
  },
  pressed: {
    opacity: 0.7,
  },
});
