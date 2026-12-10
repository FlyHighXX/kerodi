import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFreeriderViewSettings } from '@/hooks/use-freerider-view-settings';
import {
  checkWorkerHealth,
  setWorkerAlertRegistration,
  type WorkerHealthMemory,
} from '@/lib/freerider-sessions';
import {
  readWorkerAlertsEnabled,
  writeWorkerAlertsEnabled,
} from '@/lib/freerider-storage';
import {
  defaultWorkerUrl,
  isValidWorkerUrl,
  readWorkerToken,
  readWorkerUrl,
  writeWorkerToken,
  writeWorkerUrl,
} from '@/lib/freerider-worker-url';
import { useI18n } from '@/providers/locale-provider';

export default function SettingsScreen() {
  const theme = useTheme();
  const { locale, t } = useI18n();
  const {
    showUnavailable,
    setShowUnavailable,
    showExpired,
    setShowExpired,
    excludeNorway,
    setExcludeNorway,
  } = useFreeriderViewSettings();

  const [workerUrlDraft, setWorkerUrlDraft] = useState('');
  const [workerUrlSaved, setWorkerUrlSaved] = useState('');
  const [workerUrlBusy, setWorkerUrlBusy] = useState(false);
  const [workerUrlError, setWorkerUrlError] = useState<string | null>(null);
  const [workerTokenDraft, setWorkerTokenDraft] = useState('');
  const [workerTokenSaved, setWorkerTokenSaved] = useState('');
  const [workerTokenBusy, setWorkerTokenBusy] = useState(false);
  const [workerTestResult, setWorkerTestResult] = useState<string | null>(null);
  const [workerMemory, setWorkerMemory] = useState<WorkerHealthMemory | null>(null);
  const [workerAlertsEnabled, setWorkerAlertsEnabled] = useState(false);
  const [workerAlertsBusy, setWorkerAlertsBusy] = useState(false);
  const [workerAlertsError, setWorkerAlertsError] = useState<string | null>(null);
  const workerAlertsHydrated = useRef(false);

  useEffect(() => {
    let active = true;
    void readWorkerUrl().then((url) => {
      if (!active) return;
      setWorkerUrlDraft(url);
      setWorkerUrlSaved(url);
    });
    void readWorkerToken().then((token) => {
      if (!active) return;
      setWorkerTokenDraft(token);
      setWorkerTokenSaved(token);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void readWorkerAlertsEnabled().then((enabled) => {
      if (!active) return;
      setWorkerAlertsEnabled(enabled);
      workerAlertsHydrated.current = true;
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!workerAlertsHydrated.current) return;
    let active = true;
    setWorkerAlertsBusy(true);
    setWorkerAlertsError(null);
    void setWorkerAlertRegistration(workerAlertsEnabled, locale)
      .then(() => {
        if (active) void writeWorkerAlertsEnabled(workerAlertsEnabled);
      })
      .catch(() => {
        if (active) {
          setWorkerAlertsError(
            t(
              workerAlertsEnabled
                ? 'Could not enable worker alerts.'
                : 'Could not disable worker alerts.',
            ),
          );
        }
      })
      .finally(() => {
        if (active) setWorkerAlertsBusy(false);
      });
    return () => {
      active = false;
    };
  }, [locale, workerAlertsEnabled, t]);

  const saveWorkerUrl = useCallback(async () => {
    if (!isValidWorkerUrl(workerUrlDraft)) {
      setWorkerUrlError(t('Enter a full URL, for example http://100.77.0.70:8787'));
      return;
    }
    setWorkerUrlBusy(true);
    setWorkerUrlError(null);
    setWorkerTestResult(null);
    setWorkerMemory(null);
    try {
      const saved = await writeWorkerUrl(workerUrlDraft);
      setWorkerUrlDraft(saved);
      setWorkerUrlSaved(saved);
    } catch {
      setWorkerUrlError(t('Could not save the worker URL.'));
    } finally {
      setWorkerUrlBusy(false);
    }
  }, [workerUrlDraft, t]);

  const saveWorkerToken = useCallback(async () => {
    setWorkerTokenBusy(true);
    try {
      const saved = await writeWorkerToken(workerTokenDraft);
      setWorkerTokenDraft(saved);
      setWorkerTokenSaved(saved);
      setWorkerTestResult(null);
      setWorkerMemory(null);
    } finally {
      setWorkerTokenBusy(false);
    }
  }, [workerTokenDraft]);

  const resetWorkerUrl = useCallback(async () => {
    setWorkerUrlBusy(true);
    setWorkerUrlError(null);
    setWorkerTestResult(null);
    setWorkerMemory(null);
    try {
      await writeWorkerUrl('');
      const fallback = defaultWorkerUrl();
      setWorkerUrlDraft(fallback);
      setWorkerUrlSaved(fallback);
    } catch {
      setWorkerUrlError(t('Could not reset the worker URL.'));
    } finally {
      setWorkerUrlBusy(false);
    }
  }, [t]);

  const testWorkerUrl = useCallback(async () => {
    setWorkerUrlError(null);
    if (workerUrlDraft !== workerUrlSaved || workerTokenDraft !== workerTokenSaved) {
      setWorkerTestResult(t('Save the URL and token before testing it.'));
      return;
    }
    setWorkerUrlBusy(true);
    setWorkerTestResult(null);
    setWorkerMemory(null);
    try {
      const health = await checkWorkerHealth();
      setWorkerTestResult(
        health
          ? t('Worker reachable.')
          : t('Could not reach the worker. Check the URL and network.'),
      );
      setWorkerMemory(health?.memory ?? null);
    } finally {
      setWorkerUrlBusy(false);
    }
  }, [t, workerTokenDraft, workerTokenSaved, workerUrlDraft, workerUrlSaved]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">{t('Freerider settings')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('Worker connection, notifications, and route list options.')}
          </ThemedText>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">{t('Route list')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(
                'Available routes are sorted A–Z by pickup location, then return location. New detections stay pinned to the top.',
              )}
            </ThemedText>
            <ToggleRow
              label={t('Show unavailable routes')}
              value={showUnavailable}
              onChange={setShowUnavailable}
            />
            <ToggleRow
              label={t('Show expired routes')}
              value={showExpired}
              onChange={setShowExpired}
            />
            <ToggleRow
              label={t('Exclude Norway (NO)')}
              value={excludeNorway}
              onChange={setExcludeNorway}
            />
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">{t('Worker connection')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(
                'Address of the machine running the Freerider worker. Fresh installs are pre-filled with http://100.77.0.70:8787 and saved per device. Use HTTPS when exposed publicly. An optional worker token protects worker requests. Notification permission is requested automatically when needed.',
              )}
            </ThemedText>
            <TextInput
              value={workerUrlDraft}
              onChangeText={setWorkerUrlDraft}
              placeholder="http://100.77.0.70:8787"
              placeholderTextColor={theme.textSecondary}
              autoCorrect={false}
              autoCapitalize="none"
              keyboardType="url"
              style={[styles.searchInput, { backgroundColor: theme.background, color: theme.text }]}
            />
            <ThemedText type="small" themeColor="textSecondary" style={styles.workerTokenLabel}>
              {t('Worker token (optional)')}
            </ThemedText>
            <TextInput
              value={workerTokenDraft}
              onChangeText={setWorkerTokenDraft}
              placeholder={t('Set WORKER_TOKEN on worker and enter it here')}
              placeholderTextColor={theme.textSecondary}
              autoCorrect={false}
              autoCapitalize="none"
              secureTextEntry
              style={[styles.searchInput, { backgroundColor: theme.background, color: theme.text }]}
            />
            <Pressable
              onPress={() => void saveWorkerToken()}
              disabled={workerTokenBusy}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: theme.backgroundSelected },
                workerTokenBusy && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <ThemedText type="smallBold">{workerTokenBusy ? '…' : t('Save token')}</ThemedText>
            </Pressable>
            <View style={styles.workerActions}>
              <Pressable
                onPress={() => void saveWorkerUrl()}
                disabled={workerUrlBusy}
                style={({ pressed }) => [
                  styles.button,
                  { backgroundColor: theme.backgroundSelected },
                  workerUrlBusy && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold">{workerUrlBusy ? '…' : t('Save')}</ThemedText>
              </Pressable>
              <Pressable
                onPress={() => void testWorkerUrl()}
                disabled={
                  workerUrlBusy ||
                  workerUrlDraft !== workerUrlSaved ||
                  workerTokenDraft !== workerTokenSaved
                }
                hitSlop={8}>
                <ThemedText type="link">{t('Test')}</ThemedText>
              </Pressable>
              <Pressable onPress={() => void resetWorkerUrl()} disabled={workerUrlBusy} hitSlop={8}>
                <ThemedText type="link">{t('Reset')}</ThemedText>
              </Pressable>
            </View>
            <ThemedText type="small" themeColor="textSecondary">
              {workerUrlSaved
                ? t('Saved: {{url}}', { url: workerUrlSaved })
                : t('No worker URL saved yet.')}
            </ThemedText>
            {workerUrlError ? (
              <ThemedText type="small" themeColor="textSecondary">
                {workerUrlError}
              </ThemedText>
            ) : null}
            {workerTestResult ? (
              <ThemedText type="small" themeColor="textSecondary">
                {workerTestResult}
              </ThemedText>
            ) : null}
            {workerMemory ? (
              <View style={styles.workerMemory}>
                {workerMemory.workerRssMiB !== null ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('Worker RAM: {{used}}', {
                      used: formatMemory(workerMemory.workerRssMiB),
                    })}
                  </ThemedText>
                ) : null}
                {workerMemory.hostAvailableMiB !== null &&
                workerMemory.hostTotalMiB !== null ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('Host RAM: {{available}} free of {{total}}', {
                      available: formatMemory(workerMemory.hostAvailableMiB),
                      total: formatMemory(workerMemory.hostTotalMiB),
                    })}
                  </ThemedText>
                ) : null}
              </View>
            ) : null}
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.card}>
            <ThemedText type="smallBold">{t('Worker-down alerts')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t(
                'Alerts when the watchdog cannot reach the worker. Uses a separate notification channel.',
              )}
            </ThemedText>
            <ToggleRow
              label={workerAlertsBusy ? '…' : t('Worker-down alerts')}
              value={workerAlertsEnabled}
              onChange={setWorkerAlertsEnabled}
            />
            {workerAlertsError ? (
              <ThemedText type="small" themeColor="textSecondary">
                {workerAlertsError}
              </ThemedText>
            ) : null}
          </ThemedView>

          <Pressable
            onPress={() => router.push('/settings/traffic-log')}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
            <ThemedText type="smallBold">{t('Traffic log')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('See live requests between the app, worker and hertzfreerider.se.')}
            </ThemedText>
            <ThemedText type="link">{t('Open traffic log')}</ThemedText>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function formatMemory(mib: number) {
  return mib >= 1024 ? `${(mib / 1024).toFixed(1)} GB` : `${Math.round(mib)} MB`;
}

function ToggleRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  return (
    <View style={styles.toggleRow}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <Pressable
        onPress={() => onChange(!value)}
        style={({ pressed }) => [
          styles.toggleButton,
          { backgroundColor: value ? theme.backgroundSelected : theme.background },
          pressed && styles.pressed,
        ]}>
        <ThemedText type="smallBold" themeColor={value ? 'text' : 'textSecondary'}>
          {t(value ? 'On' : 'Off')}
        </ThemedText>
      </Pressable>
    </View>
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
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    maxWidth: MaxContentWidth,
  },
  header: {
    paddingTop: Spacing.four,
    gap: Spacing.half,
  },
  content: {
    gap: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  card: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  button: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.five,
  },
  workerTokenLabel: {
    marginTop: Spacing.one,
  },
  workerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  workerMemory: {
    gap: Spacing.half,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  toggleButton: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.four,
  },
  tokenBlock: {
    gap: Spacing.half,
  },
  searchInput: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 15,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.7,
  },
});
