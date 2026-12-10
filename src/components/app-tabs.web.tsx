import { Link } from 'expo-router';
import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  TabTriggerSlotProps,
  TabListProps,
} from 'expo-router/ui';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ExternalLink } from './external-link';
import { ThemedText } from './themed-text';

import { MaxWebContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { FREERIDER_SITE_URL } from '@/lib/freerider';
import { useI18n } from '@/providers/locale-provider';

const ACCENT = '#208AEF';

export default function AppTabs() {
  const { t } = useI18n();

  return (
    <Tabs>
      <TabList asChild>
        <CustomTabList>
          <TabTrigger name="index" href="/" asChild>
            <TabButton icon={{ ios: 'house.fill', web: 'home' }}>{t('Home')}</TabButton>
          </TabTrigger>
          <TabTrigger name="freerider" href="/freerider" asChild>
            <TabButton icon={{ ios: 'car.fill', web: 'directions_car' }}>{t('Freerider')}</TabButton>
          </TabTrigger>
          <TabTrigger name="listeners" href="/listeners" asChild>
            <TabButton icon={{ ios: 'bell.fill', web: 'notifications_active' }}>
              {t('Listeners')}
            </TabButton>
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton icon={{ ios: 'gear', web: 'settings' }}>{t('Settings')}</TabButton>
          </TabTrigger>
        </CustomTabList>
      </TabList>
      <TabSlot style={{ flex: 1 }} />
    </Tabs>
  );
}

type TabButtonProps = TabTriggerSlotProps & {
  icon: SymbolViewProps['name'];
};

export function TabButton({ children, icon, isFocused, ...props }: TabButtonProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const iconOnly = width < 720;

  return (
    <Pressable
      {...props}
      accessibilityLabel={String(children)}
      style={({ pressed }) => [
        styles.tabButton,
        iconOnly && styles.tabButtonCompact,
        isFocused && styles.tabButtonActive,
        pressed && styles.pressed,
      ]}>
      <SymbolView
        name={icon}
        size={16}
        tintColor={isFocused ? ACCENT : theme.textSecondary}
      />
      {iconOnly ? null : (
        <ThemedText
          type={isFocused ? 'smallBold' : 'small'}
          themeColor={isFocused ? 'text' : 'textSecondary'}
          style={isFocused && styles.tabLabelActive}>
          {children}
        </ThemedText>
      )}
    </Pressable>
  );
}

export function CustomTabList({ children, ...props }: TabListProps) {
  const { t } = useI18n();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const compact = width < 980;

  return (
    <View
      {...props}
      style={[
        styles.nav,
        {
          backgroundColor: theme.background,
          borderBottomColor: theme.backgroundElement,
        },
      ]}>
      <View style={styles.navInner}>
        <Link href="/" asChild>
          <Pressable
            accessibilityLabel={t('Home')}
            style={({ pressed }) => [styles.brand, pressed && styles.pressed]}>
            <View style={styles.logo}>
              <ThemedText style={styles.logoText}>K</ThemedText>
            </View>
            <View>
              <ThemedText style={styles.brandName}>KeRoDi</ThemedText>
              {compact ? null : (
                <ThemedText type="small" themeColor="textSecondary" style={styles.brandTagline}>
                  {t('Hertz Freerider companion')}
                </ThemedText>
              )}
            </View>
          </Pressable>
        </Link>

        <View style={styles.tabRow}>{children}</View>

        {compact ? null : (
          <ExternalLink href={FREERIDER_SITE_URL} asChild>
            <Pressable
              accessibilityRole="link"
              style={({ pressed }) => [
                styles.siteCta,
                { backgroundColor: theme.backgroundElement },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="smallBold">{t('Hertz site')}</ThemedText>
              <SymbolView
                name={{ ios: 'arrow.up.right', web: 'open_in_new' }}
                size={12}
                tintColor={theme.textSecondary}
              />
            </Pressable>
          </ExternalLink>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    width: '100%',
    alignItems: 'center',
    flexShrink: 0,
    borderBottomWidth: 1,
  },
  navInner: {
    width: '100%',
    maxWidth: MaxWebContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.four,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    cursor: 'pointer',
  },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: ACCENT,
  },
  logoText: {
    color: '#ffffff',
    fontSize: 18,
    lineHeight: 22,
    fontWeight: 800,
  },
  brandName: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: 700,
  },
  brandTagline: {
    fontSize: 11,
    lineHeight: 14,
  },
  tabRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    cursor: 'pointer',
  },
  tabButtonCompact: {
    paddingHorizontal: Spacing.two,
  },
  tabButtonActive: {
    backgroundColor: 'rgba(32, 138, 239, 0.12)',
  },
  tabLabelActive: {
    color: ACCENT,
  },
  siteCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    cursor: 'pointer',
  },
  pressed: {
    opacity: 0.7,
  },
});
