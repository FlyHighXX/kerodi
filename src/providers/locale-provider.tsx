import { useLocales } from 'expo-localization';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import {
  resolveLocale,
  translatorFor,
  type AppLocale,
  type TranslationKey,
  type TranslationOptions,
} from '@/lib/i18n';

type LocaleContextValue = {
  locale: AppLocale;
  t: (key: TranslationKey, options?: TranslationOptions) => string;
};

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'en',
  t: translatorFor('en'),
});

/** Keeps translations in sync with the device/per-app locale selected in system settings. */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const locales = useLocales();
  const firstLocale = locales[0];
  const locale = resolveLocale(firstLocale?.languageCode ?? firstLocale?.languageTag);

  const value = useMemo<LocaleContextValue>(() => ({ locale, t: translatorFor(locale) }), [locale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useI18n() {
  return useContext(LocaleContext);
}
