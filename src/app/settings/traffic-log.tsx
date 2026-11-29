import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchWorkerTrafficLogs } from '@/lib/freerider-sessions';
import {
  formatTrafficDetail,
  formatTrafficTime,
  getLocalTraffic,
  mergeTrafficEntries,
  subscribeLocalTraffic,
  type TrafficDirection,
  type TrafficLogEntry,
  type TrafficStatus,
  type WorkerTrafficEntry,
} from '@/lib/freerider-traffic-log';
import { useI18n } from '@/providers/locale-provider';

const POLL_MS = 2000;
const MAX_ENTRIES = 300;
const LOG_WIDTH = 780;
const SUCCESS_COLOR = '#2E9E5B';
const FAILURE_COLOR = '#D9534F';
const SKIPPED_COLOR = '#8A8F98';
const LEVELS = ['all', 'success', 'failure', 'skipped'] as const;

type LevelFilter = (typeof LEVELS)[number];
type Translate = (key: string, options?: Record<string, string | number>) => string;

export default function TrafficLogScreen() {
  const { t } = useI18n();
  const theme = useTheme();
  const cursorRef = useRef(0);
  const [workerEntries, setWorkerEntries] = useState<WorkerTrafficEntry[]>([]);
  const [localVersion, setLocalVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [hideLogReads, setHideLogReads] = useState(true);

  useEffect(() => subscribeLocalTraffic(() => setLocalVersion((value) => value + 1)), []);

  const poll = useCallback(async (isActive: () => boolean) => {
    try {
      const since = cursorRef.current;
      const result = await fetchWorkerTrafficLogs(since);
      if (!isActive()) return;
      const fresh = result.logs.filter((entry) => entry.id > since);
      setWorkerEntries((previous) => {
        const byId = new Map(previous.map((entry) => [entry.id, entry]));
        for (const entry of fresh) byId.set(entry.id, entry);
        return [...byId.values()].sort((a, b) => b.at - a.at).slice(-MAX_ENTRIES);
      });
      cursorRef.current = Math.max(since, result.latestId);
      setError(null);
    } catch {
      if (isActive()) setError(t('Could not load the traffic log.'));
    }
  }, [t]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void poll(() => active);
      const timer = setInterval(() => void poll(() => active), POLL_MS);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [poll]),
  );

  const entries = useMemo(() => {
    // localVersion changes when app-side traffic is recorded.
    void localVersion;
    return mergeTrafficEntries(workerEntries, getLocalTraffic()).slice(0, MAX_ENTRIES);
  }, [workerEntries, localVersion]);

  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (hideLogReads && entry.event === 'GET /logs') return false;
      if (level !== 'all' && entry.status !== level) return false;
      if (!needle) return true;
      return [
        formatTrafficTime(entry.at),
        levelLabel(entry.status, t),
        directionLabel(entry.from, t),
        directionLabel(entry.to, t),
        entry.event,
        entry.detail ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
  }, [entries, query, level, hideLogReads, t]);

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title: t('Traffic log') }} />
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">{t('Traffic log')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('Live app → worker → hertzfreerider traffic. Updates while this screen is open.')}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {error ?? t('Live')}
          </ThemedText>
        </View>

        <View style={styles.filters}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('Filter events…')}
            placeholderTextColor={theme.textSecondary}
            autoCorrect={false}
            style={[styles.filterInput, { backgroundColor: theme.background, color: theme.text }]}
          />
          <Pressable
            onPress={() => setHideLogReads((value) => !value)}
            style={({ pressed }) => [
              styles.filterButton,
              { backgroundColor: theme.backgroundSelected },
              pressed && styles.pressed,
            ]}>
            <ThemedText type="smallBold">
              {hideLogReads ? t('Show log reads') : t('Hide log reads')}
            </ThemedText>
          </Pressable>
        </View>

        <View style={styles.levels}>
          {LEVELS.map((item) => (
            <Pressable
              key={item}
              onPress={() => setLevel(item)}
              style={({ pressed }) => [
                styles.levelButton,
                { backgroundColor: level === item ? theme.backgroundSelected : theme.background },
                pressed && styles.pressed,
              ]}>
              <ThemedText
                type="smallBold"
                themeColor={level === item ? 'text' : 'textSecondary'}>
                {levelLabel(item, t)}
              </ThemedText>
            </Pressable>
          ))}
          <ThemedText type="small" themeColor="textSecondary">
            {t('{{count}} shown', { count: visibleEntries.length })}
          </ThemedText>
        </View>

        <ScrollView horizontal style={styles.tableScroll} contentContainerStyle={styles.tableContent}>
          <FlatList
            data={visibleEntries}
            style={styles.table}
            contentContainerStyle={styles.list}
            ListHeaderComponent={<LogHeader />}
            stickyHeaderIndices={[0]}
            keyExtractor={(entry) => entry.id}
            ListEmptyComponent={
              <ThemedText type="small" themeColor="textSecondary">
                {t(
                  'No traffic recorded yet. Open the Freerider tab or test the worker to generate events.',
                )}
              </ThemedText>
            }
            renderItem={({ item }) => <TrafficRow entry={item} />}
          />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function LogHeader() {
  const { t } = useI18n();
  return (
    <ThemedView type="backgroundElement" style={styles.headerRow}>
      <ThemedText type="smallBold" style={[styles.cell, styles.timeCell]}>
        {t('TIME')}
      </ThemedText>
      <ThemedText type="smallBold" style={[styles.cell, styles.levelCell]}>
        {t('LEVEL')}
      </ThemedText>
      <ThemedText type="smallBold" style={[styles.cell, styles.sourceCell]}>
        {t('FROM')}
      </ThemedText>
      <ThemedText type="smallBold" style={[styles.cell, styles.targetCell]}>
        {t('TO')}
      </ThemedText>
      <ThemedText type="smallBold" style={[styles.cell, styles.eventCell]}>
        {t('EVENT')}
      </ThemedText>
      <ThemedText type="smallBold" style={[styles.cell, styles.detailCell]}>
        {t('DETAIL')}
      </ThemedText>
    </ThemedView>
  );
}

function TrafficRow({ entry }: { entry: TrafficLogEntry }) {
  const { t } = useI18n();
  const color = levelColor(entry.status);

  return (
    <ThemedView type="backgroundElement" style={styles.row}>
      <ThemedText type="code" style={[styles.cell, styles.timeCell]}>
        {formatTrafficTime(entry.at)}
      </ThemedText>
      <View style={[styles.cell, styles.levelCell, styles.levelValue]}>
        <View style={[styles.levelDot, { backgroundColor: color }]} />
        <ThemedText type="smallBold" themeColor="textSecondary">
          {levelLabel(entry.status, t)}
        </ThemedText>
      </View>
      <ThemedText
        type="small"
        themeColor="textSecondary"
        style={[styles.cell, styles.sourceCell]}
        numberOfLines={1}>
        {directionLabel(entry.from, t)}
      </ThemedText>
      <ThemedText
        type="small"
        themeColor="textSecondary"
        style={[styles.cell, styles.targetCell]}
        numberOfLines={1}>
        {directionLabel(entry.to, t)}
      </ThemedText>
      <ThemedText type="code" style={[styles.cell, styles.eventCell]} numberOfLines={1}>
        {entry.event}
      </ThemedText>
      <ThemedText
        type="small"
        themeColor="textSecondary"
        style={[styles.cell, styles.detailCell]}
        numberOfLines={2}>
        {formatTrafficDetail(entry)}
      </ThemedText>
    </ThemedView>
  );
}

function levelLabel(status: TrafficStatus | LevelFilter, t: Translate) {
  if (status === 'failure') return t('Error');
  if (status === 'skipped') return t('Skip');
  if (status === 'success') return t('Info');
  return t('All');
}

function levelColor(status: TrafficStatus) {
  if (status === 'failure') return FAILURE_COLOR;
  if (status === 'skipped') return SKIPPED_COLOR;
  return SUCCESS_COLOR;
}

function directionLabel(direction: TrafficDirection, t: Translate) {
  if (direction === 'app') return t('App');
  if (direction === 'worker') return t('Worker');
  if (direction === 'expo') return t('Expo Push');
  return 'hertzfreerider.se';
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  header: {
    gap: Spacing.half,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  filters: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  filterInput: {
    flex: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 14,
  },
  filterButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.four,
    justifyContent: 'center',
  },
  levels: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.two,
  },
  levelButton: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.four,
  },
  tableScroll: {
    flex: 1,
  },
  tableContent: {
    paddingHorizontal: Spacing.four,
  },
  table: {
    width: LOG_WIDTH,
  },
  list: {
    gap: Spacing.one,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cell: {
    paddingHorizontal: Spacing.one,
  },
  timeCell: {
    width: 78,
  },
  levelCell: {
    width: 62,
  },
  sourceCell: {
    width: 90,
  },
  targetCell: {
    width: 110,
  },
  eventCell: {
    width: 220,
  },
  detailCell: {
    width: 220,
  },
  levelValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  levelDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  pressed: {
    opacity: 0.7,
  },
});
