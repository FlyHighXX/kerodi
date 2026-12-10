import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { TranslationKey } from '@/lib/i18n';
import {
  buildPairPatternSummary,
  formatDurationMs,
  formatHistoryDateTime,
  listHistoryStates,
  listTopPairs,
  type HistoryStateKind,
  type RouteHistoryRecord,
} from '@/lib/freerider-history';
import { useI18n } from '@/providers/locale-provider';

type Props = {
  records: RouteHistoryRecord[];
  from: string;
  to: string;
  fromLocations?: string[];
  toLocations?: string[];
  now: number;
  focusRecordId?: number | null;
  onClose: () => void;
};

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

const STATE_COLORS: Record<HistoryStateKind, string> = {
  detected: '#2E9E5B',
  'available-again': '#1F7A8C',
  unavailable: '#B26A00',
  expired: '#B23A3A',
  baseline: '#6B6F76',
};

function stateLabel(kind: HistoryStateKind): TranslationKey {
  if (kind === 'available-again') return 'AVAILABLE AGAIN';
  if (kind === 'unavailable') return 'UNAVAILABLE';
  if (kind === 'expired') return 'EXPIRED';
  if (kind === 'baseline') return 'BASELINE';
  return 'DETECTED';
}

export function FreeriderHistorySheet({
  records,
  from,
  to,
  fromLocations = [],
  toLocations = [],
  now,
  focusRecordId,
  onClose,
}: Props) {
  const theme = useTheme();
  const { t } = useI18n();
  const focusedRecord =
    focusRecordId == null ? undefined : records.find((record) => record.id === focusRecordId);
  const focusMode = focusedRecord != null;
  const initialFromSelected = focusedRecord ? [focusedRecord.fromCity] : fromLocations;
  const initialToSelected = focusedRecord ? [focusedRecord.toCity] : toLocations;
  const [fromSelected, setFromSelected] = useState(initialFromSelected);
  const [toSelected, setToSelected] = useState(initialToSelected);
  const [fromDraft, setFromDraft] = useState(initialFromSelected.join(', ') || from);
  const [toDraft, setToDraft] = useState(initialToSelected.join(', ') || to);
  const [expandedId, setExpandedId] = useState<number | null>(focusRecordId ?? null);

  const summary = useMemo(
    () =>
      buildPairPatternSummary(records, fromDraft, toDraft, now, fromSelected, toSelected),
    [fromDraft, fromSelected, now, records, toDraft, toSelected],
  );
  const topPairs = useMemo(() => listTopPairs(records).slice(0, 8), [records]);
  const recent = useMemo(
    () => (focusedRecord ? [focusedRecord] : records.slice(0, 10)),
    [focusedRecord, records],
  );

  const recentCard = (
    <ThemedView type="background" style={styles.card}>
      <ThemedText type="smallBold">
        {focusedRecord ? t('State history') : t('Recent routes')}
      </ThemedText>
      {focusedRecord ? null : (
        <ThemedText type="small" themeColor="textSecondary">
          {t('Tap a route to see its state changes.')}
        </ThemedText>
      )}
      {recent.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('Nothing recorded yet.')}
        </ThemedText>
      ) : (
        recent.map((record) => {
          const expanded = expandedId === record.id;
          const states = listHistoryStates(record);
          const current = states[states.length - 1];
          return (
            <Pressable
              key={record.id}
              onPress={() => setExpandedId(expanded ? null : record.id)}
              style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}>
              <View style={styles.recentTop}>
                <ThemedText type="small" numberOfLines={1} style={styles.recentName}>
                  {record.fromCity} → {record.toCity}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {expanded ? '▾' : '▸'}
                </ThemedText>
              </View>
              {expanded ? null : (
                <View style={styles.recentMeta}>
                  <View style={[styles.stateBadge, { backgroundColor: STATE_COLORS[current.kind] }]}>
                    <ThemedText style={styles.stateBadgeText}>
                      {t(stateLabel(current.kind))}
                    </ThemedText>
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {formatHistoryDateTime(current.at)}
                  </ThemedText>
                </View>
              )}
              {expanded ? (
                <>
                  <View style={[styles.stateTable, { borderColor: theme.backgroundSelected }]}>
                    <View
                      style={[
                        styles.stateTableHeader,
                        { borderBottomColor: theme.backgroundSelected },
                      ]}>
                      <ThemedText
                        type="smallBold"
                        themeColor="textSecondary"
                        style={[styles.stateDateCell, styles.stateHeaderText]}>
                        {t('DATE')}
                      </ThemedText>
                      <ThemedText
                        type="smallBold"
                        themeColor="textSecondary"
                        style={[styles.stateNameCell, styles.stateHeaderText]}>
                        {t('STATE')}
                      </ThemedText>
                    </View>
                    {states.map((state, index) => (
                      <View
                        key={`${record.id}-${state.at}-${state.kind}-${index}`}
                        style={[
                          styles.stateTableRow,
                          index > 0 && {
                            borderTopColor: theme.backgroundSelected,
                            borderTopWidth: StyleSheet.hairlineWidth,
                          },
                        ]}>
                        <ThemedText
                          type="code"
                          themeColor="textSecondary"
                          style={styles.stateDateCell}
                          numberOfLines={1}>
                          {formatHistoryDateTime(state.at)}
                        </ThemedText>
                        <View style={styles.stateNameCell}>
                          <View
                            style={[
                              styles.stateBadge,
                              { backgroundColor: STATE_COLORS[state.kind] },
                            ]}>
                            <ThemedText style={styles.stateBadgeText}>
                              {t(stateLabel(state.kind))}
                            </ThemedText>
                          </View>
                        </View>
                      </View>
                    ))}
                  </View>
                  {record.totalUnavailableMs ? (
                    <ThemedText type="small" themeColor="textSecondary" style={styles.stateSummary}>
                      {t('Total unavailable {{duration}}', {
                        duration: formatDurationMs(record.totalUnavailableMs),
                      })}
                    </ThemedText>
                  ) : null}
                </>
              ) : null}
            </Pressable>
          );
        })
      )}
    </ThemedView>
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <ThemedView type="backgroundElement" style={styles.sheet}>
          <View style={styles.rowBetween}>
            <ThemedText type="subtitle">{t('Route history')}</ThemedText>
            <Pressable onPress={onClose} hitSlop={8}>
              <ThemedText type="link">{t('Close')}</ThemedText>
            </Pressable>
          </View>

          <ThemedText type="small" themeColor="textSecondary">
            {t(
              'Dates and times are when Kerodi detected the route. Hertz does not publish a posted timestamp. Routes present at first launch are marked Baseline because their true detection time is unknown.',
            )}
          </ThemedText>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {focusMode ? recentCard : null}
            {focusMode ? null : (
              <>
                <View style={styles.inputRow}>
              <TextInput
                value={fromDraft}
                onChangeText={(value) => {
                  setFromDraft(value);
                  setFromSelected([]);
                }}
                placeholder={t('From')}
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
              />
              <TextInput
                value={toDraft}
                onChangeText={(value) => {
                  setToDraft(value);
                  setToSelected([]);
                }}
                placeholder={t('To')}
                placeholderTextColor={theme.textSecondary}
                style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
              />
            </View>

            <ThemedView type="background" style={styles.card}>
              <ThemedText type="smallBold">
                {summary.from || t('Any')} → {summary.to || t('Any')}
              </ThemedText>
              {summary.total === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {t('No detected posts for this pair yet.')}
                </ThemedText>
              ) : (
                <>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('{{count}} detected · {{rate}} per week', {
                      count: summary.total,
                      rate: summary.perWeek.toFixed(1),
                    })}
                  </ThemedText>
                  {summary.reappearances > 0 ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('{{count}} reappearances recorded', { count: summary.reappearances })}
                    </ThemedText>
                  ) : null}
                  {summary.busiestWeekday ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('Busiest day {{day}} · {{percent}}', {
                        day: summary.busiestWeekday.label,
                        percent: percent(summary.busiestWeekday.share),
                      })}
                    </ThemedText>
                  ) : null}
                  {summary.busiestHour ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('Busiest hour {{hour}} · {{percent}}', {
                        hour: summary.busiestHour.label,
                        percent: percent(summary.busiestHour.share),
                      })}
                    </ThemedText>
                  ) : null}
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('Last detected {{time}}', {
                      time: formatHistoryDateTime(summary.lastAt),
                    })}
                  </ThemedText>
                </>
              )}
            </ThemedView>

            {topPairs.length > 0 ? (
              <ThemedView type="background" style={styles.card}>
                <ThemedText type="smallBold">{t('Most seen pairs')}</ThemedText>
                {topPairs.map((pair) => (
                  <Pressable
                    key={`${pair.fromKey}|${pair.toKey}`}
                    onPress={() => {
                      setFromDraft(pair.from);
                      setToDraft(pair.to);
                      setFromSelected([]);
                      setToSelected([]);
                    }}
                    style={({ pressed }) => [styles.pairRow, pressed && styles.pressed]}>
                    <ThemedText type="small">
                      {pair.from} → {pair.to}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {pair.count}
                    </ThemedText>
                  </Pressable>
                ))}
              </ThemedView>
            ) : null}

                {recentCard}
              </>
            )}
          </ScrollView>
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    padding: Spacing.three,
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '85%',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  scrollContent: {
    gap: Spacing.two,
    paddingBottom: Spacing.one,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  inputRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.two,
    fontSize: 14,
  },
  card: {
    gap: Spacing.one,
    padding: Spacing.two,
    borderRadius: Spacing.two,
  },
  pairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  recentRow: {
    gap: Spacing.one,
    paddingVertical: Spacing.one,
  },
  recentTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  recentName: {
    flex: 1,
  },
  recentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  stateTable: {
    marginTop: Spacing.one,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.two,
    overflow: 'hidden',
  },
  stateTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stateTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  stateDateCell: {
    width: 104,
    fontSize: 10,
    lineHeight: 14,
  },
  stateNameCell: {
    flex: 1,
  },
  stateHeaderText: {
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.5,
  },
  stateBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.one,
    paddingVertical: 1,
    borderRadius: Spacing.one,
  },
  stateBadgeText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stateSummary: {
    marginTop: Spacing.one,
  },
  pressed: {
    opacity: 0.7,
  },
});
