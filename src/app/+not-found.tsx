import { Link } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useI18n } from '@/providers/locale-provider';

export default function NotFoundScreen() {
  const { t } = useI18n();

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ThemedText type="title">{t('Page not found')}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('The page you opened does not exist.')}
        </ThemedText>
        <Link href="/" asChild>
          <Pressable accessibilityRole="link" style={styles.link}>
            <ThemedText type="link">{t('Go home')}</ThemedText>
          </Pressable>
        </Link>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  link: {
    paddingVertical: Spacing.two,
  },
});
