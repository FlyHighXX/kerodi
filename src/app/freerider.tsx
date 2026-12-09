import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FreeriderHistorySheet } from '@/components/freerider-history-sheet';
import { FreeriderRouteLink } from '@/components/freerider-route-link';
import { LocationSearchField } from '@/components/location-search-field';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFreeriderFilters } from '@/hooks/use-freerider-filters';
import { useFreeriderRoutes } from '@/hooks/use-freerider-routes';
import { useFreeriderViewSettings } from '@/hooks/use-freerider-view-settings';
import {
  FREERIDER_SITE_URL,
  filterRoutes,
  formatDuration,
  formatLocalDateTime,
  type FreerideLocation,
  type RouteOffer,
} from '@/lib/freerider';
import {
  formatDetectionText,
  formatHistoryTime,
  routeFromHistory,
  type RouteHistoryRecord,
} from '@/lib/freerider-history';
import { loadFreeriderLocations } from '@/lib/freerider-locations';
import { registerFreeriderScrollToTop } from '@/lib/freerider-scroll-to-top';
import { useI18n } from '@/providers/locale-provider';

function formatClock(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function FreeriderScreen() {
  const theme = useTheme();
  const { t } = useI18n();
  const {
    fromQuery,
    setFromQuery,
    toQuery,
    setToQuery,
    fromLocations,
    toLocations,
    toggleFromLocation,
    toggleToLocation,
    clearLocations,
  } = useFreeriderFilters();
  const { showUnavailable, showExpired, excludeNorway } = useFreeriderViewSettings();
  const [locations, setLocations] = useState<FreerideLocation[]>([]);
  const [newOnly, setNewOnly] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyFocusId, setHistoryFocusId] = useState<number | null>(null);
  const listRef = useRef<FlatList<RouteOffer>>(null);

  useEffect(
    () =>
      registerFreeriderScrollToTop(() => {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      }),
    [],
  );

  useEffect(() => {
    let active = true;
    void loadFreeriderLocations().then(({ locations: loaded }) => {
      if (active) setLocations(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const {
    routes,
    loading,
    error,
    workerUnreachable,
    lastUpdated,
    cooldownSeconds,
    refreshReadyBanner,
    newIds,
    history,
    refresh,
    markAllSeen,
  } = useFreeriderRoutes();

  const newIdSet = useMemo(() => new Set(newIds), [newIds]);
  const openHistory = useCallback((recordId: number | null = null) => {
    setHistoryFocusId(recordId);
    setHistoryVisible(true);
  }, []);
  const closeHistory = useCallback(() => {
    setHistoryVisible(false);
    setHistoryFocusId(null);
  }, []);
  const isExcludedCountry = useCallback(
    (country?: string | null) => excludeNorway && (country ?? '').trim().toUpperCase() === 'NO',
    [excludeNorway],
  );

  const visibleHistory = useMemo(
    () =>
      history.filter(
        (record) => !isExcludedCountry(record.country) && !isExcludedCountry(record.returnCountry),
      ),
    [history, isExcludedCountry],
  );
  const historyById = useMemo(
    () => new Map(visibleHistory.map((record) => [record.id, record])),
    [visibleHistory],
  );
  const activeRoutes = useMemo(
    () =>
      routes.filter(
        (route) =>
          !isExcludedCountry(route.pickupLocation.country) &&
          !isExcludedCountry(route.returnLocation.country),
      ),
    [isExcludedCountry, routes],
  );
  const activeIds = useMemo(() => new Set(activeRoutes.map((route) => route.id)), [activeRoutes]);
  const inactiveRoutes = useMemo(() => {
    if (!showUnavailable && !showExpired) return [];
    return visibleHistory
      .filter((record) => {
        if (activeIds.has(record.id) || record.status === 'active') return false;
        if (record.status === 'unavailable') return showUnavailable;
        if (record.status === 'expired') return showExpired;
        return false;
      })
      .map(routeFromHistory);
  }, [activeIds, showExpired, showUnavailable, visibleHistory]);
  const filtered = useMemo(
    () => [
      ...filterRoutes(
        activeRoutes,
        fromQuery,
        toQuery,
        fromLocations,
        toLocations,
        newOnly,
        newIdSet,
        newIds,
        'location',
      ),
      ...filterRoutes(
        inactiveRoutes,
        fromQuery,
        toQuery,
        fromLocations,
        toLocations,
        newOnly,
        newIdSet,
        newIds,
      ),
    ],
    [
      activeRoutes,
      fromLocations,
      fromQuery,
      inactiveRoutes,
      newIdSet,
      newIds,
      newOnly,
      toLocations,
      toQuery,
    ],
  );
  const hiddenInactive = useMemo(() => {
    let unavailable = 0;
    let expired = 0;
    for (const record of visibleHistory) {
      if (activeIds.has(record.id) || record.status === 'active') continue;
      if (record.status === 'unavailable' && !showUnavailable) unavailable += 1;
      if (record.status === 'expired' && !showExpired) expired += 1;
    }
    return { unavailable, expired };
  }, [activeIds, showExpired, showUnavailable, visibleHistory]);

  const renderItem = useCallback(
    ({ item }: { item: RouteOffer }) => (
      <RouteCard
        route={item}
        isNew={newIdSet.has(item.id)}
        record={historyById.get(item.id)}
        onOpenHistory={() => openHistory(item.id)}
      />
    ),
    [historyById, newIdSet, openHistory],
  );

  const fromLabel = fromLocations.length > 0 ? fromLocations.join(', ') : fromQuery;
  const toLabel = toLocations.length > 0 ? toLocations.join(', ') : toQuery;
  const filterSummary = [
    fromLabel ? t('From {{query}}', { query: fromLabel }) : null,
    toLabel ? t('To {{query}}', { query: toLabel }) : null,
    excludeNorway ? t('NO excluded') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const listHeader = (
    <View style={styles.listHeader}>
      {workerUnreachable ? (
        <ThemedView type="backgroundElement" style={styles.workerBanner}>
          <ThemedText type="smallBold">{t('Worker unreachable — showing cached routes')}</ThemedText>
        </ThemedView>
      ) : null}
      <ThemedView type="backgroundElement" style={styles.viewFilterCard}>
        <View style={styles.rowBetween}>
          <ThemedText type="smallBold">{t('Route filter')}</ThemedText>
          {fromQuery || toQuery || fromLocations.length > 0 || toLocations.length > 0 ? (
            <Pressable onPress={clearLocations} hitSlop={8}>
              <ThemedText type="link">{t('Clear places')}</ThemedText>
            </Pressable>
          ) : null}
        </View>
        <LocationSearchField
          label={t('FROM')}
          value={fromQuery}
          onChangeValue={setFromQuery}
          locations={locations}
          placeholder={t('e.g. Stockholm')}
          selected={fromLocations}
          onToggleSelected={toggleFromLocation}
        />
        <LocationSearchField
          label={t('TO')}
          value={toQuery}
          onChangeValue={setToQuery}
          locations={locations}
          placeholder={t('e.g. Göteborg')}
          selected={toLocations}
          onToggleSelected={toggleToLocation}
        />
      </ThemedView>

      <ThemedView type="backgroundElement" style={styles.statusCard}>
        <View style={styles.rowBetween}>
          <View style={styles.statusInfo}>
            <ThemedText type="small" themeColor="textSecondary">
              {lastUpdated
                ? t('Updated {{time}}', { time: formatClock(lastUpdated) })
                : t('Not loaded yet')}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {cooldownSeconds > 0
                ? t('Next update in {{seconds}}s', { seconds: cooldownSeconds })
                : t('Ready for update')}
            </ThemedText>
          </View>
          <View style={styles.statusActions}>
            <Pressable onPress={() => openHistory(null)} hitSlop={8}>
              <ThemedText type="link">{t('History')}</ThemedText>
            </Pressable>
            {newIds.length > 0 ? (
              <Pressable onPress={markAllSeen} hitSlop={8}>
                <ThemedText type="link">
                  {t('{{count}} new · Mark seen', { count: newIds.length })}
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        </View>
        {filterSummary ? (
          <ThemedText type="small" themeColor="textSecondary">
            {filterSummary}
          </ThemedText>
        ) : null}
        {hiddenInactive.unavailable + hiddenInactive.expired > 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('Hidden: {{unavailable}} unavailable · {{expired}} expired', {
              unavailable: hiddenInactive.unavailable,
              expired: hiddenInactive.expired,
            })}
          </ThemedText>
        ) : null}
        {error ? (
          <ThemedText type="small" themeColor="textSecondary">
            {error}
            {Platform.OS === 'web'
              ? t(' The site does not allow browser requests from other origins — try the native app.')
              : ''}
          </ThemedText>
        ) : null}
      </ThemedView>

      <View style={styles.routesHeader}>
        <Pressable
          onPress={() => setNewOnly((value) => !value)}
          style={({ pressed }) => [
            styles.chip,
            { backgroundColor: newOnly ? theme.backgroundSelected : theme.background },
            pressed && styles.pressed,
          ]}>
          <ThemedText type="small" themeColor={newOnly ? 'text' : 'textSecondary'}>
            {t('New only')}
          </ThemedText>
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary">
          {t('{{count}} shown', { count: filtered.length })}
        </ThemedText>
      </View>
    </View>
  );

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">Freerider</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('Hertz routes. Alerts are sent by the worker.')}
          </ThemedText>
        </View>

        <View style={styles.body}>
          <FlatList
            ref={listRef}
            data={filtered}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderItem}
            ListHeaderComponent={listHeader}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              loading ? (
                <View style={styles.center}>
                  <ActivityIndicator color={theme.textSecondary} />
                </View>
              ) : (
                <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
                  {error
                    ? t('No routes could be loaded.')
                    : routes.length === 0
                      ? t('No routes are available right now.')
                      : t('No routes match these filters.')}
                </ThemedText>
              )
            }
            showsVerticalScrollIndicator={false}
          />
          {refreshReadyBanner ? (
            <View pointerEvents="box-none" style={styles.bannerOverlay}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Update available')}
                onPress={() => void refresh({ force: true })}
                style={({ pressed }) => [
                  styles.updateBanner,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: theme.backgroundSelected,
                  },
                  pressed && styles.pressed,
                ]}>
                <View style={styles.updateBannerCopy}>
                  <ThemedText type="smallBold">{t('Update available')}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('Tap to refresh routes.')}
                  </ThemedText>
                </View>
                <ThemedText type="link" style={styles.updateBannerAction}>
                  ↻
                </ThemedText>
              </Pressable>
            </View>
          ) : null}
        </View>
      </SafeAreaView>

      {historyVisible ? (
        <FreeriderHistorySheet
          key={`${fromQuery}|${toQuery}|${fromLocations.join(',')}|${toLocations.join(',')}|${historyFocusId ?? ''}`}
          records={visibleHistory}
          from={fromLabel}
          to={toLabel}
          fromLocations={fromLocations}
          toLocations={toLocations}
          now={lastUpdated ?? 0}
          focusRecordId={historyFocusId}
          onClose={closeHistory}
        />
      ) : null}
    </ThemedView>
  );
}

function RouteCard({
  route,
  isNew,
  record,
  onOpenHistory,
}: {
  route: RouteOffer;
  isNew: boolean;
  record?: RouteHistoryRecord;
  onOpenHistory: () => void;
}) {
  const { t } = useI18n();
  const badgeLabel =
    record?.status === 'unavailable'
      ? t('UNAVAILABLE')
      : record?.status === 'expired'
        ? t('EXPIRED')
        : isNew
          ? t('NEW')
          : null;

  return (
    <ThemedView type="backgroundElement" style={styles.routeCard}>
      <View style={styles.routeTop}>
        <View style={styles.routeTitle}>
          <ThemedText type="smallBold">
            {route.pickupName} → {route.returnName}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {route.carModel || t('Car on request')}
          </ThemedText>
        </View>
        {badgeLabel ? (
          <View
            style={[
              styles.badge,
              record?.status === 'unavailable' && styles.badgeUnavailable,
              record?.status === 'expired' && styles.badgeExpired,
            ]}>
            <ThemedText type="smallBold">{badgeLabel}</ThemedText>
          </View>
        ) : null}
      </View>

      <View style={styles.facts}>
        <ThemedText type="small">{route.distance} km</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          ·
        </ThemedText>
        <ThemedText type="small">{formatDuration(route.travelTime)}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          · {route.pickupLocation.country.toUpperCase()}
        </ThemedText>
      </View>

      <ThemedText type="small" themeColor="textSecondary">
        {t('Available {{time}}', { time: formatLocalDateTime(route.availableAt) })}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('Return by {{time}}', { time: formatLocalDateTime(route.latestReturn) })}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {t('Expires {{time}}', { time: formatLocalDateTime(route.expireTime) })}
      </ThemedText>
      {record ? (
        <Pressable
          onPress={onOpenHistory}
          hitSlop={4}
          style={({ pressed }) => [styles.historyButton, pressed && styles.pressed]}>
          <ThemedText type="small" themeColor="textSecondary">
            {formatDetectionText(record)}
            {record.status === 'active' || !record.disappearedAt
              ? ''
              : t(' · Gone {{time}}', { time: formatHistoryTime(record.disappearedAt) })}
          </ThemedText>
          {record.reappearanceCount ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('Seen again {{count}}×', { count: record.reappearanceCount })}
              {record.lastReappearedAt
                ? t(' · Last {{time}}', { time: formatHistoryTime(record.lastReappearedAt) })
                : ''}
            </ThemedText>
          ) : null}
          <ThemedText type="link">{t('View full history')}</ThemedText>
        </Pressable>
      ) : null}

      <FreeriderRouteLink
        url={FREERIDER_SITE_URL}
        pickupName={route.pickupName}
        returnName={route.returnName}
        carModel={route.carModel}
        style={styles.siteLink}>
        <ThemedText type="linkPrimary">{t('Book on hertzfreerider.se')}</ThemedText>
      </FreeriderRouteLink>
    </ThemedView>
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
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    maxWidth: MaxContentWidth,
  },
  header: {
    paddingTop: Spacing.four,
    gap: Spacing.half,
  },
  body: {
    flex: 1,
  },
  listContent: {
    gap: Spacing.two,
    paddingBottom: BottomTabInset + Spacing.four,
  },
  listHeader: {
    gap: Spacing.two,
    paddingBottom: Spacing.one,
  },
  bannerOverlay: {
    position: 'absolute',
    top: Spacing.two,
    left: 0,
    right: 0,
    zIndex: 20,
    alignItems: 'center',
  },
  updateBanner: {
    width: '100%',
    maxWidth: 420,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 6,
  },
  updateBannerCopy: {
    flex: 1,
    gap: Spacing.half,
  },
  updateBannerAction: {
    fontSize: 20,
    lineHeight: 22,
  },
  workerBanner: {
    padding: Spacing.two,
    borderRadius: Spacing.three,
  },
  viewFilterCard: {
    gap: Spacing.two,
    padding: Spacing.two,
    borderRadius: Spacing.three,
  },
  statusCard: {
    gap: Spacing.one,
    padding: Spacing.two,
    borderRadius: Spacing.three,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  statusInfo: {
    flex: 1,
    gap: Spacing.half,
  },
  statusActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  routesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  chip: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.three,
  },
  routeCard: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Spacing.three,
  },
  routeTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  routeTitle: {
    flex: 1,
    gap: Spacing.half,
  },
  badge: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half,
    borderRadius: Spacing.two,
    backgroundColor: '#FFCC00',
  },
  badgeUnavailable: {
    backgroundColor: '#E8A33D',
  },
  badgeExpired: {
    backgroundColor: '#8E8E93',
  },
  facts: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  historyButton: {
    alignSelf: 'flex-start',
    gap: Spacing.half,
  },
  siteLink: {
    alignSelf: 'flex-start',
    marginTop: Spacing.one,
  },
  center: {
    paddingVertical: Spacing.five,
    alignItems: 'center',
  },
  empty: {
    textAlign: 'center',
    paddingTop: Spacing.five,
  },
  pressed: {
    opacity: 0.7,
  },
});
