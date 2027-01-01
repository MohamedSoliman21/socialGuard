import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import es from '@/messages/es.json';

export type Locale = 'en' | 'ar' | 'es';

type NestedKeyOf<T> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? `${K}.${NestedKeyOf<T[K]>}`
    : K;
}[keyof T & string];

export type Messages = typeof en;
export type TranslationKey = NestedKeyOf<Messages>;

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

const DICTIONARIES: Record<Locale, Messages> = {
  en,
  ar,
  es,
};

function resolvePath(obj: unknown, path: string): string | undefined {
  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

export function translate(locale: Locale, key: TranslationKey): string {
  return resolvePath(DICTIONARIES[locale], key) ?? resolvePath(en, key) ?? key;
}

export function getLocaleDir(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
