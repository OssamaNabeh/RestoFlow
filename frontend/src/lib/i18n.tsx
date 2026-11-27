'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Locale = 'ar' | 'en';
export type Direction = 'rtl' | 'ltr';

export interface I18nContextValue {
  locale: 'ar' | 'en';
  dir: 'rtl' | 'ltr';
  isRTL: boolean;
  setLocale: (l: 'ar' | 'en') => void;
  toggleLocale: () => void;
  t: (ar: string, en: string) => string;
}

const STORAGE_KEY = 'restoflow_locale';

const defaultContext: I18nContextValue = {
  locale: 'ar',
  dir: 'rtl',
  isRTL: true,
  setLocale: () => undefined,
  toggleLocale: () => undefined,
  t: (ar: string) => ar,
};

const I18nContext = createContext<I18nContextValue>(defaultContext);

export function I18nProvider({
  children,
  defaultLocale = 'ar',
}: {
  children: React.ReactNode;
  defaultLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'ar' || saved === 'en') {
        setLocaleState(saved);
      }
    } catch {
      // Ignore storage access errors in restricted webviews.
    }
  }, []);

  useEffect(() => {
    const dir: Direction = locale === 'ar' ? 'rtl' : 'ltr';
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = dir;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage errors.
    }
  }, [locale]);

  const setLocale = useCallback((nextLocale: Locale) => {
    setLocaleState(nextLocale);
  }, []);

  const toggleLocale = useCallback(() => {
    setLocaleState((prev) => (prev === 'ar' ? 'en' : 'ar'));
  }, []);

  const t = useCallback(
    (ar: string, en: string) => {
      return locale === 'ar' ? ar : en;
    },
    [locale]
  );

  const value = useMemo<I18nContextValue>(() => {
    const dir: Direction = locale === 'ar' ? 'rtl' : 'ltr';
    return {
      locale,
      dir,
      isRTL: dir === 'rtl',
      setLocale,
      toggleLocale,
      t,
    };
  }, [locale, setLocale, toggleLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): {
  locale: 'ar' | 'en';
  dir: 'rtl' | 'ltr';
  setLocale: (l: 'ar' | 'en') => void;
  toggleLocale: () => void;
  t: (ar: string, en: string) => string;
} {
  return useContext(I18nContext);
}
