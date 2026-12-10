import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { LocationSearchField } from '@/components/location-search-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFreeriderViewSettings } from '@/hooks/use-freerider-view-settings';
import {
  foldText,
  type FreerideLocation,
  type FreeriderListenerRule,
} from '@/lib/freerider';
import { ensureFreeriderPushToken, readStoredFreeriderPushToken } from '@/lib/freerider-push';
import {
  DURATION_PRESETS,
  formatDurationLabel,
  formatRemaining,
  loadFreeriderSessions,
  readSelectedDuration,
  startFreeriderSession,
  stopFreeriderSession,
  writeSelectedDuration,
  type FreeriderSession,
} from '@/lib/freerider-sessions';
import { useI18n } from '@/providers/locale-provider';

type Props = {
  rules: FreeriderListenerRule[];
  onRulesChange: (rules: FreeriderListenerRule[]) => void;
  onAddRule: () => string;
  locations: FreerideLocation[];
};

function sameRule(session: FreeriderSession, rule: FreeriderListenerRule) {
  return (
    foldText(session.from) === foldText(rule.from) && foldText(session.to) === foldText(rule.to)
  );
}

function ListenerCheckbox({ checked }: { checked: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.checkbox,
        {
          backgroundColor: checked ? theme.backgroundSelected : theme.background,
          borderColor: theme.textSecondary,
        },
      ]}>
      {checked ? (
        <ThemedText type="smallBold" themeColor="text">
          ✓
        </ThemedText>
      ) : null}
    </View>
  );
}

export function FreeriderListenerPanel({
  rules,
  onRulesChange,
  onAddRule,
  locations,
}: Props) {
  const theme = useTheme();
  const { locale, t } = useI18n();
  const { excludeNorway } = useFreeriderViewSettings();
  const syncingExclusionRef = useRef(false);
  const [pushToken, setPushToken] = useState<string | null>(null);
  const [sessions, setSessions] = useState<FreeriderSession[]>([]);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [durationVisible, setDurationVisible] = useState(false);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [menuRuleId, setMenuRuleId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (token: string) => {
    setSessions(await loadFreeriderSessions(token));
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const token = await readStoredFreeriderPushToken();
        if (!active) return;
        setPushToken(token);
        if (token) await load(token);
      })();
      return () => {
        active = false;
      };
    }, [load]),
  );

  useEffect(() => {
    let active = true;
    void readSelectedDuration().then((minutes) => {
      if (active) setDurationMinutes(minutes);
    });
    const timer = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  // Keep already-running listeners in sync when filters or notification language change.
  useEffect(() => {
    if (!pushToken || syncingExclusionRef.current) return;
    const desired = excludeNorway ? 'NO' : '';
    const stale = sessions.filter(
      (session) =>
        (session.excludeCountry ?? '') !== desired || (session.locale ?? 'en') !== locale,
    );
    if (stale.length === 0) return;

    syncingExclusionRef.current = true;
    void Promise.all(
      stale.map((session) =>
        startFreeriderSession({
          token: pushToken,
          from: session.from,
          to: session.to,
          durationMinutes: session.durationMinutes,
          excludeCountry: desired,
          locale,
        }),
      ),
    )
      .then(() => load(pushToken))
      .catch(() => {})
      .finally(() => {
        syncingExclusionRef.current = false;
      });
  }, [excludeNorway, load, locale, pushToken, sessions]);

  const activeToken = useCallback(async () => {
    const token = await ensureFreeriderPushToken(locale);
    if (!token) {
      setError(t('Allow notifications for Kerodi in system settings to start a listener.'));
      return null;
    }
    setPushToken(token);
    return token;
  }, [locale, t]);

  const updateRule = useCallback(
    (id: string, patch: Partial<FreeriderListenerRule>) => {
      onRulesChange(rules.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
    },
    [onRulesChange, rules],
  );

  const handleStartRule = useCallback(
    async (rule: FreeriderListenerRule) => {
      setBusy(true);
      setError(null);
      try {
        const token = await activeToken();
        if (!token) return;
        await startFreeriderSession({
          token,
          from: rule.from.trim(),
          to: rule.to.trim(),
          durationMinutes,
          excludeCountry: excludeNorway ? 'NO' : '',
          locale,
        });
        await load(token);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Could not reach the worker.'));
      } finally {
        setBusy(false);
      }
    },
    [activeToken, durationMinutes, excludeNorway, load, locale, t],
  );

  const handleStopSession = useCallback(
    async (session: FreeriderSession) => {
      setBusy(true);
      setError(null);
      try {
        const token = await activeToken();
        if (!token) return;
        await stopFreeriderSession(token, session.id);
        await load(token);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Could not reach the worker.'));
      } finally {
        setBusy(false);
      }
    },
    [activeToken, load, t],
  );

  const handleStopAll = useCallback(async () => {
    const token = await activeToken();
    if (!token || sessions.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const session of sessions) {
        await stopFreeriderSession(token, session.id);
      }
      await load(token);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Could not reach the worker.'));
    } finally {
      setBusy(false);
    }
  }, [activeToken, load, sessions, t]);

  const handleDeleteRule = useCallback(
    async (rule: FreeriderListenerRule) => {
      const session = sessions.find((candidate) => sameRule(candidate, rule));
      if (pushToken && session) {
        setBusy(true);
        try {
          await stopFreeriderSession(pushToken, session.id);
          await load(pushToken);
        } catch {
          // Remove the saved listener even if the worker could not be reached.
        } finally {
          setBusy(false);
        }
      }
      onRulesChange(rules.filter((candidate) => candidate.id !== rule.id));
      setMenuRuleId(null);
      if (expandedRuleId === rule.id) setExpandedRuleId(null);
    },
    [expandedRuleId, load, onRulesChange, pushToken, rules, sessions],
  );

  const handleMoveRule = useCallback(
    (index: number, offset: number) => {
      const target = index + offset;
      if (target < 0 || target >= rules.length) return;
      const next = [...rules];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      onRulesChange(next);
      setMenuRuleId(null);
    },
    [onRulesChange, rules],
  );

  const chooseDuration = useCallback(async (minutes: number) => {
    setDurationMinutes(minutes);
    setDurationVisible(false);
    await writeSelectedDuration(minutes);
  }, []);

  const addRule = useCallback(() => {
    setExpandedRuleId(onAddRule());
  }, [onAddRule]);

  const matchedSessionIds = new Set(
    rules
      .map((rule) => sessions.find((candidate) => sameRule(candidate, rule))?.id)
      .filter((id): id is string => !!id),
  );
  const otherSessions = sessions.filter((session) => !matchedSessionIds.has(session.id));

  return (
    <View style={styles.container}>
      <ThemedView type="backgroundElement" style={styles.panel}>
        <View style={styles.rowBetween}>
          <ThemedText type="smallBold">{t('Saved listeners')}</ThemedText>
          <View style={styles.panelActions}>
            {sessions.length > 0 ? (
              <Pressable onPress={() => void handleStopAll()} hitSlop={8} disabled={busy}>
                <ThemedText type="link">{t('Stop all')}</ThemedText>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setDurationVisible(true)} hitSlop={8}>
              <ThemedText type="small" themeColor="textSecondary">
                {formatDurationLabel(durationMinutes)} ▾
              </ThemedText>
            </Pressable>
          </View>
        </View>

        {rules.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('No saved listeners yet. Add one to start listening.')}
          </ThemedText>
        ) : null}

        {rules.map((rule, index) => {
          const session = sessions.find((candidate) => sameRule(candidate, rule));
          const expanded = expandedRuleId === rule.id;
          return (
            <View key={rule.id} style={styles.ruleCard}>
              <View style={styles.ruleTop}>
                <Pressable
                  onPress={() =>
                    void (session ? handleStopSession(session) : handleStartRule(rule))
                  }
                  disabled={busy}
                  hitSlop={6}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !!session, disabled: busy }}
                  accessibilityLabel={session ? t('Stop') : t('Listen')}
                  style={styles.checkboxButton}>
                  <ListenerCheckbox checked={!!session} />
                </Pressable>
                <Pressable
                  onPress={() => setExpandedRuleId(expanded ? null : rule.id)}
                  hitSlop={4}
                  style={styles.ruleTitle}>
                  <ThemedText type="smallBold">
                    {rule.from.trim() || t('Any')} → {rule.to.trim() || t('Any')}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {session
                      ? t('Listening · {{time}}', { time: formatRemaining(session.expiresAt, now) })
                      : t('Not listening')}
                  </ThemedText>
                </Pressable>
                <Pressable
                  onPress={() => setMenuRuleId(menuRuleId === rule.id ? null : rule.id)}
                  hitSlop={8}>
                  <ThemedText type="smallBold">≡</ThemedText>
                </Pressable>
              </View>

              {menuRuleId === rule.id ? (
                <View style={styles.menu}>
                  <Pressable
                    onPress={() => {
                      setExpandedRuleId(expanded ? null : rule.id);
                      setMenuRuleId(null);
                    }}
                    style={styles.menuRow}>
                    <ThemedText type="small">{expanded ? t('Hide') : t('Edit')}</ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={() => handleMoveRule(index, -1)}
                    disabled={index === 0}
                    style={styles.menuRow}>
                    <ThemedText type="small">↑ {t('Move up')}</ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={() => handleMoveRule(index, 1)}
                    disabled={index === rules.length - 1}
                    style={styles.menuRow}>
                    <ThemedText type="small">↓ {t('Move down')}</ThemedText>
                  </Pressable>
                  <Pressable onPress={() => void handleDeleteRule(rule)} style={styles.menuRow}>
                    <ThemedText type="small">{t('Delete')}</ThemedText>
                  </Pressable>
                </View>
              ) : null}

              {expanded ? (
                <View style={styles.editor}>
                  <LocationSearchField
                    label={t('FROM')}
                    value={rule.from}
                    onChangeValue={(from) => updateRule(rule.id, { from })}
                    locations={locations}
                  />
                  <LocationSearchField
                    label={t('TO')}
                    value={rule.to}
                    onChangeValue={(to) => updateRule(rule.id, { to })}
                    locations={locations}
                  />
                </View>
              ) : null}
            </View>
          );
        })}

        {otherSessions.length > 0 ? (
          <View style={styles.otherBlock}>
            <ThemedText type="smallBold">{t('Other active listeners')}</ThemedText>
            {otherSessions.map((session) => (
              <View key={session.id} style={styles.otherRow}>
                <ThemedText type="small" style={styles.ruleTitle}>
                  {session.from || t('Any')} → {session.to || t('Any')}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {formatRemaining(session.expiresAt, now)}
                </ThemedText>
                <Pressable onPress={() => void handleStopSession(session)} hitSlop={6}>
                  <ThemedText type="link">{t('Stop')}</ThemedText>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        <Pressable onPress={addRule} hitSlop={8} style={({ pressed }) => pressed && styles.pressed}>
          <ThemedText type="link">{t('Add listener')}</ThemedText>
        </Pressable>

        {busy ? <ActivityIndicator size="small" color={theme.textSecondary} /> : null}
        {error ? (
          <ThemedText type="small" themeColor="textSecondary">
            {error}
          </ThemedText>
        ) : null}
      </ThemedView>

      <Modal
        visible={durationVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDurationVisible(false)}>
        <Pressable style={styles.backdrop} onPress={() => setDurationVisible(false)}>
          <ThemedView type="backgroundElement" style={styles.sheet}>
            <ThemedText type="smallBold">{t('Listen for')}</ThemedText>
            {DURATION_PRESETS.map((minutes) => (
              <Pressable
                key={minutes}
                onPress={() => void chooseDuration(minutes)}
                style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                <ThemedText type="small">{formatDurationLabel(minutes)}</ThemedText>
              </Pressable>
            ))}
          </ThemedView>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.one,
  },
  panel: {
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
  panelActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  ruleCard: {
    gap: Spacing.one,
    paddingVertical: Spacing.one,
  },
  ruleTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  ruleTitle: {
    flex: 1,
    gap: Spacing.half,
  },
  checkboxButton: {
    padding: Spacing.half,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: Spacing.half,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menu: {
    gap: Spacing.half,
    paddingLeft: Spacing.four,
    paddingVertical: Spacing.half,
  },
  menuRow: {
    paddingVertical: Spacing.half,
  },
  editor: {
    gap: Spacing.two,
    paddingTop: Spacing.one,
  },
  otherBlock: {
    gap: Spacing.one,
    paddingTop: Spacing.two,
  },
  otherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    padding: Spacing.four,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  optionRow: {
    paddingVertical: Spacing.two,
  },
  pressed: {
    opacity: 0.7,
  },
});
