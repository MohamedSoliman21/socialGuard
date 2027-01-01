import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import es from '@/messages/es.json';

export type Locale = 'en' | 'ar' | 'es';
export type TranslationKey = keyof typeof en;

export const LOCALES: Array<{
  code: Locale;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}> = [
  { code: 'en', label: 'EN', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ar', label: 'AR', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'es', label: 'ES', nativeLabel: 'Español', dir: 'ltr' },
];

const DICTIONARIES: Record<Locale, Record<TranslationKey, string>> = {
  en,
  ar,
  es,
};

export function translate(locale: Locale, key: TranslationKey): string {
  return DICTIONARIES[locale]?.[key] ?? en[key];
}

export function getLocaleDir(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
