import { Stack } from 'expo-router';

import { useI18n } from '@/providers/locale-provider';

export default function SettingsLayout() {
  const { t } = useI18n();

  return (
    <Stack>
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="traffic-log" options={{ title: t('Traffic log') }} />
    </Stack>
  );
}
