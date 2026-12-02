import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FreeriderListenerPanel } from '@/components/freerider-listener-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useFreeriderListenerRules } from '@/hooks/use-freerider-listener-rules';
import type { FreerideLocation } from '@/lib/freerider';
import { loadFreeriderLocations } from '@/lib/freerider-locations';
import { useI18n } from '@/providers/locale-provider';

export default function ListenersScreen() {
  const { t } = useI18n();
  const { rules, setRules, addRule } = useFreeriderListenerRules();
  const [locations, setLocations] = useState<FreerideLocation[]>([]);

  useEffect(() => {
    let active = true;
    void loadFreeriderLocations().then(({ locations: loaded }) => {
      if (active) setLocations(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <ThemedText type="subtitle">{t('Listeners')}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t(
              'Saved FROM/TO pairs that send background alerts. The route list filter is separate.',
            )}
          </ThemedText>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <FreeriderListenerPanel
            rules={rules}
            onRulesChange={setRules}
            onAddRule={addRule}
            locations={locations}
          />
        </ScrollView>
      </SafeAreaView>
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
});
