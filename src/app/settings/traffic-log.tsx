import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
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
const SUCCESS_COLOR = '#2E9E5B';
const FAILURE_COLOR = '#D9534F';
const SKIPPED_COLOR = '#8A8F98';

export default function TrafficLogScreen() {
  const { t } = useI18n();
  const cursorRef = useRef(0);
  const [workerEntries, setWorkerEntries] = useState<WorkerTrafficEntry[]>([]);
  const [localVersion, setLocalVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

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
        return [...byId.values()]
          .sort((a, b) => b.at - a.at)
          .slice(-MAX_ENTRIES);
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

        <FlatList
          data={entries}
          keyExtractor={(entry) => entry.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <ThemedText type="small" themeColor="textSecondary">
              {t(
                'No traffic recorded yet. Open the Freerider tab or test the worker to generate events.',
              )}
            </ThemedText>
          }
          renderItem={({ item }) => <TrafficRow entry={item} />}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

function TrafficRow({ entry }: { entry: TrafficLogEntry }) {
  const { t } = useI18n();
  const statusColor =
    entry.status === 'failure'
      ? FAILURE_COLOR
      : entry.status === 'skipped'
        ? SKIPPED_COLOR
        : SUCCESS_COLOR;
  const detail = formatTrafficDetail(entry);

  return (
    <ThemedView type="backgroundElement" style={styles.row}>
      <View style={styles.rowTop}>
        <ThemedText type="smallBold">{formatTrafficTime(entry.at)}</ThemedText>
        <View style={styles.status}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <ThemedText type="small" themeColor="textSecondary">
            {statusLabel(entry.status, t)}
          </ThemedText>
        </View>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {directionLabel(entry.from, t)} → {directionLabel(entry.to, t)}
      </ThemedText>
      <ThemedText type="code">{entry.event}</ThemedText>
      {detail ? (
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      ) : null}
    </ThemedView>
  );
}

function statusLabel(status: TrafficStatus, t: (key: string) => string) {
  if (status === 'failure') return t('Failure');
  if (status === 'skipped') return t('Skipped');
  return t('Success');
}

function directionLabel(direction: TrafficDirection, t: (key: string) => string) {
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
  list: {
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  row: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
