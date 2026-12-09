import { DarkTheme, DefaultTheme, router, ThemeProvider } from 'expo-router';
import Head from 'expo-router/head';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { addFreeriderNotificationOpenListener } from '@/lib/freerider-push';
import { registerKerodiServiceWorker } from '@/lib/pwa';
import { LocaleProvider, useI18n } from '@/providers/locale-provider';

SplashScreen.preventAutoHideAsync();

function WebAppHead() {
  const { locale } = useI18n();

  return (
    <Head>
      <link
        key={locale}
        rel="manifest"
        href={locale === 'sv' ? '/manifest.sv.webmanifest' : '/manifest.webmanifest'}
      />
      <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      <meta name="theme-color" content="#208AEF" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content="Kerodi" />
      <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    </Head>
  );
}

export default function TabLayout() {
  const colorScheme = useColorScheme();

  useEffect(
    () =>
      addFreeriderNotificationOpenListener(() => {
        router.push('/freerider');
      }),
    [],
  );

  useEffect(() => {
    if (Platform.OS === 'web') void registerKerodiServiceWorker();
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <LocaleProvider>
        {Platform.OS === 'web' ? <WebAppHead /> : null}
        <AnimatedSplashOverlay />
        <AppTabs />
      </LocaleProvider>
    </ThemeProvider>
  );
}
