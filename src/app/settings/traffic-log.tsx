import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchWorkerTrafficLogs } from '@/lib/freerider-sessions';
import {
  clearLocalTraffic,
  formatTrafficDateTime,
  formatTrafficTime,
  getLocalTraffic,
  mergeTrafficEntries,
  subscribeLocalTraffic,
  type TrafficDirection,
  type TrafficLogEntry,
  type TrafficStatus,
  type WorkerTrafficEntry,
  type WorkerTrafficStats,
} from '@/lib/freerider-traffic-log';
import { useI18n } from '@/providers/locale-provider';

const POLL_MS = 2000;
const LATEST_ID_TIMEOUT_MS = 1500;
const MAX_ENTRIES = 300;
const SUCCESS_COLOR = '#2E9E5B';
const FAILURE_COLOR = '#D9534F';
const SKIPPED_COLOR = '#8A8F98';
const LEVELS = ['all', 'success', 'failure', 'skipped'] as const;

/** Kept across screen mounts so a cleared view does not refill on revisit. */
let clearedThroughWorkerId = 0;

type LevelFilter = (typeof LEVELS)[number];
type Translate = (key: string, options?: Record<string, string | number>) => string;

export default function TrafficLogScreen() {
  const { t } = useI18n();
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const wideTimestamp = Platform.OS === 'web' && windowWidth >= 720;
  const cursorRef = useRef(clearedThroughWorkerId);
  const latestWorkerIdRef = useRef(clearedThroughWorkerId);
  const generationRef = useRef(0);
  const clearingRef = useRef(false);
  const listRef = useRef<FlatList<TrafficLogEntry>>(null);
  const followRef = useRef(true);
  const hideLogReadsRef = useRef(true);
  const [workerEntries, setWorkerEntries] = useState<WorkerTrafficEntry[]>([]);
  const [workerStats, setWorkerStats] = useState<WorkerTrafficStats | null>(null);
  const [localVersion, setLocalVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [hideLogReads, setHideLogReads] = useState(true);
  const [follow, setFollow] = useState(true);
  const [clearVisible, setClearVisible] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [selected, setSelected] = useState<TrafficLogEntry | null>(null);

  useEffect(
    () =>
      subscribeLocalTraffic((entry) => {
        if (hideLogReadsRef.current && entry.event === 'GET /logs') return;
        setLocalVersion((value) => value + 1);
      }),
    [],
  );
  useEffect(() => {
    followRef.current = follow;
  }, [follow]);
  useEffect(() => {
    hideLogReadsRef.current = hideLogReads;
  }, [hideLogReads]);

  const poll = useCallback(async (isActive: () => boolean) => {
    if (clearingRef.current) return;
    const generation = generationRef.current;
    try {
      const since = cursorRef.current;
      const result = await fetchWorkerTrafficLogs(since);
      if (!isActive() || generation !== generationRef.current) return;
      setWorkerStats(result.stats);
      if (result.latestId < since) {
        // The worker log restarted while this screen was open. Drop the old
        // rows and start again from the new id sequence.
        cursorRef.current = 0;
        latestWorkerIdRef.current = 0;
        clearedThroughWorkerId = 0;
        setWorkerEntries([]);
        setError(null);
        return;
      }
      latestWorkerIdRef.current = result.latestId;
      const fresh = result.logs.filter((entry) => entry.id > since);
      cursorRef.current = Math.max(since, result.latestId);
      if (fresh.length === 0) {
        setError(null);
        return;
      }
      setWorkerEntries((previous) => {
        const byId = new Map(previous.map((entry) => [entry.id, entry]));
        for (const entry of fresh) byId.set(entry.id, entry);
        return [...byId.values()].sort((a, b) => b.at - a.at).slice(0, MAX_ENTRIES);
      });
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
    return mergeTrafficEntries(workerEntries, getLocalTraffic())
      .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
      .slice(0, MAX_ENTRIES);
  }, [workerEntries, localVersion]);

  // Oldest first: the newest event is always the last row, like a log tail.
  const visibleEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries
      .filter((entry) => {
        if (hideLogReads && entry.event === 'GET /logs') return false;
        if (level !== 'all' && entry.status !== level) return false;
        if (!needle) return true;
        return [
          formatTrafficDateTime(entry.at),
          levelLabel(entry.status, t),
          directionLabel(entry.from, t),
          directionLabel(entry.to, t),
          entry.event,
          entry.detail ?? '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }, [entries, query, level, hideLogReads, t]);

  // Following is an explicit choice: scrolling never turns it off. While it is
  // on, any new content snaps back to the tail; while it is off, the current
  // position is left alone even as the log grows.
  const scrollToLatest = useCallback(() => {
    listRef.current?.scrollToEnd({ animated: false });
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (followRef.current) scrollToLatest();
  }, [scrollToLatest]);

  const latestVisibleId = visibleEntries.length
    ? visibleEntries[visibleEntries.length - 1].id
    : null;
  useEffect(() => {
    if (latestVisibleId !== null && followRef.current) scrollToLatest();
  }, [latestVisibleId, scrollToLatest]);

  const clearLog = useCallback(async () => {
    setClearVisible(false);
    setClearing(true);
    clearingRef.current = true;
    generationRef.current += 1;
    try {
      // Advance past the shared rows that exist right now, so clearing this
      // device's view does not let them reappear on the next poll. The worker
      // log itself is left untouched.
      let latest = latestWorkerIdRef.current;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LATEST_ID_TIMEOUT_MS);
      try {
        latest = (await fetchWorkerTrafficLogs(0, controller.signal)).latestId;
      } catch {
        // Clearing the device view must also work while the worker is offline.
      } finally {
        clearTimeout(timer);
      }
      latestWorkerIdRef.current = latest;
      cursorRef.current = latest;
      clearedThroughWorkerId = latest;
      clearLocalTraffic();
      setWorkerEntries([]);
      setLocalVersion((value) => value + 1);
      setError(null);
    } finally {
      clearingRef.current = false;
      setClearing(false);
    }
  }, []);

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

        {workerStats ? <TrafficStatsPanel stats={workerStats} /> : null}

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
          <Pressable
            onPress={() => {
              if (followRef.current) {
                followRef.current = false;
                setFollow(false);
              } else {
                followRef.current = true;
                setFollow(true);
                scrollToLatest();
              }
            }}
            style={({ pressed }) => [
              styles.followButton,
              {
                backgroundColor: follow ? theme.backgroundSelected : theme.background,
              },
              pressed && styles.pressed,
            ]}>
            <ThemedText type="smallBold" themeColor={follow ? 'text' : 'textSecondary'}>
              {follow ? t('Pause following') : t('Scroll to latest')}
            </ThemedText>
          </Pressable>
          <Pressable
            disabled={clearing}
            onPress={() => setClearVisible(true)}
            style={({ pressed }) => [
              styles.clearButton,
              { backgroundColor: theme.background },
              pressed && styles.pressed,
              clearing && styles.disabled,
            ]}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              {clearing ? t('Clearing…') : t('Clear log')}
            </ThemedText>
          </Pressable>
        </View>

        <LogHeader wideTimestamp={wideTimestamp} />
        <FlatList
          ref={listRef}
          data={visibleEntries}
          style={styles.table}
          contentContainerStyle={styles.list}
          keyExtractor={(entry) => entry.id}
          onContentSizeChange={handleContentSizeChange}
          ListEmptyComponent={
            <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
              {t(
                'No traffic recorded yet. Open the Freerider tab or test the worker to generate events.',
              )}
            </ThemedText>
          }
          renderItem={({ item, index }) => (
            <TrafficRow
              entry={item}
              striped={index % 2 === 1}
              wideTimestamp={wideTimestamp}
              onPress={() => setSelected(item)}
            />
          )}
        />
      </SafeAreaView>

      <Modal
        visible={selected !== null}
        onRequestClose={() => setSelected(null)}
        animationType="slide"
        presentationStyle="pageSheet">
        <ThemedView style={styles.modalContainer}>
          <SafeAreaView style={styles.modalSafeArea} edges={['top', 'left', 'right', 'bottom']}>
            <View style={styles.modalHeader}>
              <ThemedText type="subtitle">{t('Details')}</ThemedText>
              <Pressable onPress={() => setSelected(null)} style={styles.modalClose} hitSlop={8}>
                <ThemedText type="smallBold">{t('Close')}</ThemedText>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.modalContent}>
              {selected ? (
                <>
                  <DetailRow label={t('TIME')} value={formatTrafficDateTime(selected.at)} />
                  <DetailRow label={t('LEVEL')} value={levelLabel(selected.status, t)} />
                  <DetailRow label={t('FROM')} value={directionLabel(selected.from, t, true)} />
                  <DetailRow label={t('TO')} value={directionLabel(selected.to, t, true)} />
                  <DetailRow label={t('REQUEST')} value={selected.event} />
                  <DetailRow label={t('DETAIL')} value={selected.detail || '—'} />
                  <DetailRow
                    label={t('HTTP status')}
                    value={selected.httpStatus ? String(selected.httpStatus) : '—'}
                  />
                  <DetailRow
                    label={t('Duration')}
                    value={
                      typeof selected.durationMs === 'number'
                        ? `${selected.durationMs} ms`
                        : '—'
                    }
                  />
                  <DetailRow label={t('Request ID')} value={selected.requestId ?? '—'} />
                </>
              ) : null}
            </ScrollView>
          </SafeAreaView>
        </ThemedView>
      </Modal>

      <Modal
        visible={clearVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!clearing) setClearVisible(false);
        }}>
        <Pressable
          style={styles.confirmBackdrop}
          onPress={() => {
            if (!clearing) setClearVisible(false);
          }}>
          <ThemedView type="backgroundElement" style={styles.confirmSheet}>
            <ThemedText type="subtitle">{t('Clear log?')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('This clears the log on this device only. The shared worker log is kept.')}
            </ThemedText>
            <View style={styles.confirmActions}>
              <Pressable
                disabled={clearing}
                onPress={() => setClearVisible(false)}
                style={({ pressed }) => [
                  styles.confirmButton,
                  pressed && styles.pressed,
                  clearing && styles.disabled,
                ]}>
                <ThemedText type="smallBold">{t('Cancel')}</ThemedText>
              </Pressable>
              <Pressable
                disabled={clearing}
                onPress={() => void clearLog()}
                style={({ pressed }) => [
                  styles.confirmButton,
                  pressed && styles.pressed,
                  clearing && styles.disabled,
                ]}>
                <ThemedText type="smallBold" style={{ color: FAILURE_COLOR }}>
                  {clearing ? t('Clearing…') : t('Clear log')}
                </ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

function TrafficStatsPanel({ stats }: { stats: WorkerTrafficStats }) {
  const { t } = useI18n();
  const theme = useTheme();
  const [open, setOpen] = useState(Platform.OS === 'web');
  const today = stats.today;
  const callsToday = today ? today.success + today.failure : 0;
  const usageToday = today?.bytes ?? null;
  const skippedToday = today?.skipped ?? 0;
  const maxCalls = Math.max(
    1,
    ...stats.days.map((day) => day.success + day.failure),
  );
  const topEvents = today
    ? Object.entries(today.events)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
    : [];
  const lastCall = stats.lastCall;

  return (
    <ThemedView type="backgroundElement" style={styles.statsCard}>
      <View style={styles.statsHeader}>
        <View style={styles.statsHeaderText}>
          <ThemedText type="smallBold">{t('Hertz traffic')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('{{calls}} calls today · {{size}} usage · {{skipped}} skipped', {
              calls: callsToday,
              size: usageToday === null ? '—' : formatBytes(usageToday),
              skipped: skippedToday,
            })}
          </ThemedText>
        </View>
        <Pressable
          onPress={() => setOpen((value) => !value)}
          style={({ pressed }) => [styles.statsToggle, pressed && styles.pressed]}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            {open ? t('Hide stats') : t('Show stats')}
          </ThemedText>
        </Pressable>
      </View>

      {open ? (
        <>
          <View style={styles.statsToday}>
            <StatBlock label={t('Today')} value={callsToday} />
            <StatBlock
              label={t('OK')}
              value={today?.success ?? 0}
              color={SUCCESS_COLOR}
            />
            <StatBlock
              label={t('Errors')}
              value={today?.failure ?? 0}
              color={FAILURE_COLOR}
            />
            <StatBlock label={t('SkipShort')} value={skippedToday} color={SKIPPED_COLOR} />
          </View>

          <View style={styles.statsDays}>
            {stats.days.map((day) => {
              const calls = day.success + day.failure;
              const height = Math.max(2, Math.round((calls / maxCalls) * 32));
              return (
                <View key={day.day} style={styles.statsDay}>
                  <ThemedText type="code" themeColor="textSecondary" style={styles.statsDayCount}>
                    {calls}
                  </ThemedText>
                  <View
                    style={[
                      styles.statsBarTrack,
                      { backgroundColor: theme.backgroundSelected },
                    ]}>
                    <View style={[styles.statsBar, { height }]} />
                  </View>
                  <ThemedText type="code" themeColor="textSecondary" style={styles.statsDayLabel}>
                    {day.day.slice(5)}
                  </ThemedText>
                </View>
              );
            })}
          </View>

          <View style={styles.statsUsage}>
            <ThemedText type="smallBold">{t('Daily usage')}</ThemedText>
            {stats.days.map((day) => (
              <View key={day.day} style={styles.statsUsageRow}>
                <ThemedText type="code" themeColor="textSecondary" style={styles.statsUsageDay}>
                  {day.day.slice(5)}
                </ThemedText>
                <ThemedText type="code" themeColor="textSecondary" style={styles.statsUsageCalls}>
                  {t('{{count}} calls', { count: day.success + day.failure })}
                </ThemedText>
                <ThemedText type="code" themeColor="textSecondary" style={styles.statsUsageBytes}>
                  {day.bytes === null ? '—' : formatBytes(day.bytes)}
                </ThemedText>
              </View>
            ))}
          </View>

          {topEvents.length > 0 ? (
            <View style={styles.statsEvents}>
              {topEvents.map(([event, count]) => (
                <View key={event} style={styles.statsEventRow}>
                  <ThemedText
                    type="code"
                    themeColor="textSecondary"
                    numberOfLines={1}
                    style={styles.statsEventName}>
                    {event}
                  </ThemedText>
                  <ThemedText type="code" themeColor="textSecondary">
                    {count}
                  </ThemedText>
                </View>
              ))}
            </View>
          ) : null}

          <ThemedText type="small" themeColor="textSecondary" style={styles.statsMemory}>
            {lastCall
              ? t(
                  'Last log read: {{entries}} rows · {{response}} response · {{heap}} heap · {{duration}} ms',
                  {
                    entries: lastCall.entries,
                    response: formatBytes(lastCall.responseBytes),
                    heap: `${lastCall.heapEstimated ? '~' : '+'}${formatBytes(lastCall.heapDeltaBytes)}`,
                    duration: lastCall.durationMs,
                  },
                )
              : t('Waiting for the next log read to measure memory.')}
          </ThemedText>
          {stats.log ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.statsMemory}>
              {t('Log buffer: {{entries}}/{{limit}} rows · {{size}} · ~{{average}}/row', {
                entries: stats.log.entries,
                limit: stats.log.limit,
                size: formatBytes(stats.log.bytes),
                average: formatBytes(stats.log.averageBytes),
              })}
            </ThemedText>
          ) : null}
        </>
      ) : null}
    </ThemedView>
  );
}

function StatBlock({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText type="code" style={[styles.statValue, color ? { color } : null]}>
        {value}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </View>
  );
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  if (value < 1024) return `${Math.round(value)} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`;
}

function LogHeader({ wideTimestamp }: { wideTimestamp: boolean }) {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <ThemedView
      type="backgroundElement"
      style={[styles.headerRow, { borderBottomColor: theme.backgroundSelected }]}>
      <ThemedText
        type="smallBold"
        themeColor="textSecondary"
        style={[styles.cell, wideTimestamp ? styles.timeCellWide : styles.timeCell]}>
        {t('TIME')}
      </ThemedText>
      <ThemedText type="smallBold" themeColor="textSecondary" style={[styles.cell, styles.levelCell]}>
        {t('LEVEL')}
      </ThemedText>
      <ThemedText type="smallBold" themeColor="textSecondary" style={[styles.cell, styles.flexCell]}>
        {t('SEND')}
      </ThemedText>
      <ThemedText type="smallBold" themeColor="textSecondary" style={[styles.cell, styles.flexCell]}>
        {t('RECEIVE')}
      </ThemedText>
      <ThemedText
        type="smallBold"
        themeColor="textSecondary"
        style={[styles.cell, styles.requestCell]}>
        {t('REQUEST')}
      </ThemedText>
    </ThemedView>
  );
}

function TrafficRow({
  entry,
  striped,
  wideTimestamp,
  onPress,
}: {
  entry: TrafficLogEntry;
  striped: boolean;
  wideTimestamp: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const theme = useTheme();
  const color = levelColor(entry.status);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.backgroundSelected },
        striped && { backgroundColor: theme.backgroundElement },
        pressed && styles.pressed,
      ]}>
      <ThemedText
        type="code"
        style={[
          styles.cell,
          wideTimestamp ? styles.timeCellWide : styles.timeCell,
          { color: theme.textSecondary, opacity: 0.75 },
        ]}
        numberOfLines={1}>
        {wideTimestamp ? formatTrafficDateTime(entry.at) : formatTrafficTime(entry.at)}
      </ThemedText>
      <View style={[styles.cell, styles.levelCell, styles.levelValue]}>
        <View style={[styles.levelDot, { backgroundColor: color }]} />
        <ThemedText type="smallBold" themeColor="textSecondary" numberOfLines={1}>
          {levelLabel(entry.status, t, true)}
        </ThemedText>
      </View>
      <ThemedText
        type="small"
        style={[styles.cell, styles.flexCell]}
        numberOfLines={1}>
        {directionLabel(entry.from, t)}
      </ThemedText>
      <ThemedText
        type="small"
        style={[styles.cell, styles.flexCell]}
        numberOfLines={1}>
        {directionLabel(entry.to, t)}
      </ThemedText>
      <ThemedText type="code" style={[styles.cell, styles.requestCell]} numberOfLines={1}>
        {entry.event}
      </ThemedText>
    </Pressable>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.detailRow, { borderBottomColor: theme.backgroundSelected }]}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.detailLabel}>
        {label}
      </ThemedText>
      <ThemedText type="small" style={styles.detailValue} selectable>
        {value}
      </ThemedText>
    </View>
  );
}

function levelLabel(status: TrafficStatus | LevelFilter, t: Translate, short = false) {
  if (status === 'failure') return t('Error');
  if (status === 'skipped') return short ? t('SkipShort') : t('Skip');
  if (status === 'success') return t('Info');
  return t('All');
}

function levelColor(status: TrafficStatus) {
  if (status === 'failure') return FAILURE_COLOR;
  if (status === 'skipped') return SKIPPED_COLOR;
  return SUCCESS_COLOR;
}

function directionLabel(direction: TrafficDirection, t: Translate, detailed = false) {
  if (direction === 'app') return t('App');
  if (direction === 'host') return detailed ? t('Local host') : t('Host');
  if (direction === 'worker') return t('Worker');
  if (direction === 'expo') return detailed ? t('Expo Push') : t('Expo');
  return detailed ? 'hertzfreerider.se' : t('Hertz');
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
  statsCard: {
    marginHorizontal: Spacing.four,
    marginBottom: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  statsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  statsHeaderText: {
    flex: 1,
    gap: Spacing.half,
  },
  statsToggle: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.four,
  },
  statsToday: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  stat: {
    flex: 1,
    gap: Spacing.half,
  },
  statValue: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '700',
  },
  statsDays: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.one,
    paddingTop: Spacing.one,
  },
  statsDay: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statsDayCount: {
    fontSize: 10,
    lineHeight: 12,
  },
  statsBarTrack: {
    width: '100%',
    height: 32,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    borderRadius: 2,
  },
  statsBar: {
    width: '100%',
    borderRadius: 2,
    backgroundColor: SUCCESS_COLOR,
  },
  statsDayLabel: {
    fontSize: 10,
    lineHeight: 12,
  },
  statsUsage: {
    gap: 2,
    paddingTop: Spacing.one,
  },
  statsUsageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  statsUsageDay: {
    width: 40,
    fontSize: 11,
  },
  statsUsageCalls: {
    flex: 1,
    fontSize: 11,
  },
  statsUsageBytes: {
    minWidth: 64,
    textAlign: 'right',
    fontSize: 11,
  },
  statsEvents: {
    gap: 2,
  },
  statsEventRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  statsEventName: {
    flex: 1,
    fontSize: 11,
  },
  statsMemory: {
    fontSize: 12,
    lineHeight: 16,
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
    flexWrap: 'wrap',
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
  followButton: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.four,
  },
  clearButton: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.four,
  },
  disabled: {
    opacity: 0.5,
  },
  table: {
    flex: 1,
    width: '100%',
  },
  list: {
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cell: {
    paddingHorizontal: Spacing.half,
    minWidth: 0,
  },
  timeCell: {
    width: 74,
  },
  timeCellWide: {
    width: 154,
  },
  levelCell: {
    width: 52,
  },
  flexCell: {
    flex: 1,
  },
  requestCell: {
    flex: 2,
  },
  levelValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
  },
  levelDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  emptyText: {
    paddingVertical: Spacing.three,
  },
  pressed: {
    opacity: 0.7,
  },
  modalContainer: {
    flex: 1,
  },
  modalSafeArea: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  modalClose: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  modalContent: {
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.one,
  },
  detailRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  detailLabel: {
    width: 110,
  },
  detailValue: {
    flex: 1,
  },
  confirmBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  confirmSheet: {
    borderRadius: Spacing.three,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.two,
  },
  confirmButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.four,
  },
});
