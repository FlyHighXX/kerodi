import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  deviceLocale,
  translatorFor,
  type AppLocale,
} from '@/lib/i18n';

const PUSH_TOKEN_KEY = 'kerodi.freerider.push-token.v1';
export const FREERIDER_NOTIFICATION_CHANNEL = 'freerider';
export const WORKER_NOTIFICATION_CHANNEL = 'worker';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function configureAndroidNotificationChannels(locale: AppLocale = deviceLocale()) {
  if (Platform.OS !== 'android') return;
  const t = translatorFor(locale);

  await Notifications.setNotificationChannelAsync(FREERIDER_NOTIFICATION_CHANNEL, {
    name: t('New Freerider routes'),
    description: t('Alerts for new routes matching your From/To search'),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#FFCC00',
    sound: 'default',
  });

  await Notifications.setNotificationChannelAsync(WORKER_NOTIFICATION_CHANNEL, {
    name: t('Worker status'),
    description: t('Alerts when the Freerider worker is unreachable or recovers'),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#FF9800',
    sound: 'default',
  });
}

export async function registerFreeriderPushToken(locale: AppLocale = deviceLocale()) {
  if (Platform.OS === 'web') return null;

  await configureAndroidNotificationChannels(locale);

  const { status } = await Notifications.getPermissionsAsync();
  const finalStatus =
    status === 'granted' ? status : (await Notifications.requestPermissionsAsync()).status;
  if (finalStatus !== 'granted') return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return null;

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
  return token;
}

export async function readStoredFreeriderPushToken() {
  try {
    return await AsyncStorage.getItem(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

/**
 * Returns the saved push token, asking for notification permission on first
 * use. Feed checks happen in the external worker; the app only registers the
 * token used by listeners started on the Freerider tab.
 */
export async function ensureFreeriderPushToken(locale: AppLocale = deviceLocale()) {
  await configureAndroidNotificationChannels(locale);
  const stored = await readStoredFreeriderPushToken();
  if (stored) return stored;
  return registerFreeriderPushToken(locale);
}

export function addFreeriderNotificationOpenListener(onOpen: () => void) {
  const subscription = Notifications.addNotificationResponseReceivedListener(() => onOpen());
  return () => subscription.remove();
}
