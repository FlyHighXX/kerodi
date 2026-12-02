import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  foldText,
  matchesLocationQuery,
  type FreerideLocation,
} from '@/lib/freerider';
import { useI18n } from '@/providers/locale-provider';

type Props = {
  label: string;
  value: string;
  onChangeValue: (value: string) => void;
  locations: FreerideLocation[];
  placeholder?: string;
  /** Checkbox selections are kept separately so more than one store can be chosen. */
  selected?: string[];
  onToggleSelected?: (name: string) => void;
};

function Checkbox({ checked }: { checked: boolean }) {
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

/** Text search with checkbox store suggestions, shared by view filters and listeners. */
export function LocationSearchField({
  label,
  value,
  onChangeValue,
  locations,
  placeholder,
  selected = [],
  onToggleSelected,
}: Props) {
  const theme = useTheme();
  const { t } = useI18n();
  const [showAll, setShowAll] = useState(false);
  const [focused, setFocused] = useState(false);
  const multiSelect = !!onToggleSelected;

  const selectedKeys = useMemo(() => new Set(selected.map(foldText)), [selected]);
  const matches = useMemo(
    () =>
      value.trim()
        ? locations.filter((location) => matchesLocationQuery(location, value))
        : locations,
    [locations, value],
  );
  const visible =
    focused || value.trim() ? (showAll ? matches.slice(0, 40) : matches.slice(0, 6)) : [];

  return (
    <View style={styles.field}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <TextInput
        value={value}
        onChangeText={onChangeValue}
        onFocus={() => setFocused(true)}
        placeholder={placeholder ?? t('Any location')}
        placeholderTextColor={theme.textSecondary}
        autoCorrect={false}
        autoCapitalize="none"
        style={[styles.input, { backgroundColor: theme.background, color: theme.text }]}
      />
      {multiSelect && selected.length > 0 ? (
        <View style={styles.selectedList}>
          {selected.map((name) => (
            <Pressable
              key={foldText(name)}
              onPress={() => onToggleSelected?.(name)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.selectedChip,
                { backgroundColor: theme.backgroundSelected },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="small" themeColor="text">
                ✓ {name} ×
              </ThemedText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {visible.length > 0 ? (
        <ScrollView
          style={styles.suggestionList}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          showsVerticalScrollIndicator>
          {visible.map((location) => {
            const checked = multiSelect
              ? selectedKeys.has(foldText(location.name))
              : foldText(location.name) === foldText(value);
            return (
              <Pressable
                key={location.tracCode}
                onPress={() => {
                  if (multiSelect) {
                    onToggleSelected?.(location.name);
                    return;
                  }
                  onChangeValue(checked ? '' : location.name);
                  setFocused(false);
                }}
                style={({ pressed }) => [styles.suggestionRow, pressed && styles.pressed]}>
                <Checkbox checked={checked} />
                <ThemedText type="small" style={styles.suggestionName}>
                  {location.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {[location.city, location.country?.toUpperCase()].filter(Boolean).join(', ')}
                </ThemedText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      {matches.length > 6 ? (
        <Pressable onPress={() => setShowAll((current) => !current)} hitSlop={8}>
          <ThemedText type="link">
            {showAll ? t('Show fewer') : t('Show all {{count}} stores', { count: matches.length })}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: Spacing.half,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 15,
  },
  selectedList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
  selectedChip: {
    paddingVertical: Spacing.half,
    paddingHorizontal: Spacing.two,
    borderRadius: Spacing.three,
  },
  suggestionList: {
    maxHeight: 150,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.half,
  },
  suggestionName: {
    flex: 1,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: Spacing.half,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
