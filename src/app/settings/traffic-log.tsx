import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchWorkerTrafficLogs } from '@/lib/freerider-sessions';
import {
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
const FOLLOW_PAUSE_THRESHOLD_PX = 40;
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
  const listRef = useRef<FlatList<TrafficLogEntry>>(null);
  const followRef = useRef(true);
  const atBottomRef = useRef(false);
  const programmaticScrollUntilRef = useRef(0);
  const hideLogReadsRef = useRef(true);
  const [workerEntries, setWorkerEntries] = useState<WorkerTrafficEntry[]>([]);
  const [localVersion, setLocalVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [hideLogReads, setHideLogReads] = useState(true);
  const [follow, setFollow] = useState(true);
  const [isAtBottom, setIsAtBottom] = useState(false);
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
    try {
      const since = cursorRef.current;
      const result = await fetchWorkerTrafficLogs(since);
      if (!isActive()) return;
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
      })
      .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }, [entries, query, level, hideLogReads, t]);

  const scrollToLatest = useCallback(() => {
    // Ignore scroll events caused by this programmatic jump so they cannot be
    // mistaken for the user scrolling away from the tail.
    programmaticScrollUntilRef.current = Date.now() + 500;
    if (!atBottomRef.current) {
      atBottomRef.current = true;
      setIsAtBottom(true);
    }
    if (!followRef.current) {
      followRef.current = true;
      setFollow(true);
    }
    listRef.current?.scrollToEnd({ animated: false });
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (followRef.current) scrollToLatest();
  }, [scrollToLatest]);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Date.now() < programmaticScrollUntilRef.current) return;
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom =
      contentSize.height - layoutMeasurement.height - contentOffset.y;
    const atBottom = distanceFromBottom <= FOLLOW_PAUSE_THRESHOLD_PX;
    if (atBottomRef.current !== atBottom) {
      atBottomRef.current = atBottom;
      setIsAtBottom(atBottom);
    }
    if (!atBottom && followRef.current) {
      followRef.current = false;
      setFollow(false);
    }
  }, []);

  const followingAtBottom = follow && isAtBottom;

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
          <Pressable
            onPress={() => {
              if (followingAtBottom) {
                followRef.current = false;
                setFollow(false);
              } else {
                scrollToLatest();
              }
            }}
            style={({ pressed }) => [
              styles.followButton,
              {
                backgroundColor: followingAtBottom
                  ? theme.backgroundSelected
                  : theme.background,
              },
              pressed && styles.pressed,
            ]}>
            <ThemedText
              type="smallBold"
              themeColor={followingAtBottom ? 'text' : 'textSecondary'}>
              {followingAtBottom ? t('Pause following') : t('Scroll to latest')}
            </ThemedText>
          </Pressable>
        </View>

        <LogHeader />
        <FlatList
          ref={listRef}
          data={visibleEntries}
          style={styles.table}
          contentContainerStyle={styles.list}
          keyExtractor={(entry) => entry.id}
          onScroll={handleScroll}
          onContentSizeChange={handleContentSizeChange}
          scrollEventThrottle={16}
          ListEmptyComponent={
            <ThemedText type="small" themeColor="textSecondary" style={styles.emptyText}>
              {t(
                'No traffic recorded yet. Open the Freerider tab or test the worker to generate events.',
              )}
            </ThemedText>
          }
          renderItem={({ item, index }) => (
            <TrafficRow entry={item} striped={index % 2 === 1} onPress={() => setSelected(item)} />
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
                  <DetailRow label={t('TIME')} value={new Date(selected.at).toLocaleString()} />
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
    </ThemedView>
  );
}

function LogHeader() {
  const { t } = useI18n();
  const theme = useTheme();
  return (
    <ThemedView
      type="backgroundElement"
      style={[styles.headerRow, { borderBottomColor: theme.backgroundSelected }]}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={[styles.cell, styles.timeCell]}>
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
  onPress,
}: {
  entry: TrafficLogEntry;
  striped: boolean;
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
        style={[styles.cell, styles.timeCell, { color: theme.textSecondary, opacity: 0.75 }]}
        numberOfLines={1}>
        {formatTrafficTime(entry.at)}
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
    width: 58,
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
});
