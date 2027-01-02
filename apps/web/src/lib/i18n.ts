import en from '@/messages/en.json';
import ar from '@/messages/ar.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import de from '@/messages/de.json';
import ru from '@/messages/ru.json';
import ja from '@/messages/ja.json';
import zh from '@/messages/zh.json';
import ko from '@/messages/ko.json';
import hi from '@/messages/hi.json';

export type Locale = 'en' | 'ar' | 'es' | 'fr' | 'de' | 'ru' | 'ja' | 'zh' | 'ko' | 'hi';

type NestedKeyOf<T> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? `${K}.${NestedKeyOf<T[K]>}`
    : K;
}[keyof T & string];

export type Messages = typeof en;
export type TranslationKey = NestedKeyOf<Messages>;
export type TranslationParams = Record<string, string | number>;

export const LOCALES: Array<{
  code: Locale;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}> = [
  { code: 'en', label: 'EN', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ar', label: 'AR', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'es', label: 'ES', nativeLabel: 'Español', dir: 'ltr' },
  { code: 'fr', label: 'FR', nativeLabel: 'Français', dir: 'ltr' },
  { code: 'de', label: 'DE', nativeLabel: 'Deutsch', dir: 'ltr' },
  { code: 'ru', label: 'RU', nativeLabel: 'Русский', dir: 'ltr' },
  { code: 'ja', label: 'JA', nativeLabel: '日本語', dir: 'ltr' },
  { code: 'zh', label: 'ZH', nativeLabel: '中文', dir: 'ltr' },
  { code: 'ko', label: 'KO', nativeLabel: '한국어', dir: 'ltr' },
  { code: 'hi', label: 'HI', nativeLabel: 'हिन्दी', dir: 'ltr' },
];

export const VALID_LOCALES = new Set<string>(LOCALES.map((l) => l.code));

const DICTIONARIES: Record<Locale, Messages> = {
  en,
  ar,
  es,
  fr,
  de,
  ru,
  ja,
  zh,
  ko,
  hi,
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

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const template = resolvePath(DICTIONARIES[locale], key) ?? resolvePath(en, key) ?? key;
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    params[k] !== undefined ? String(params[k]) : `{{${k}}}`
  );
}

export type EnumCategory = 'roles' | 'statuses' | 'outcomes' | 'severities' | 'authMethods' | 'scopes';

export function translateEnum(
  locale: Locale,
  category: EnumCategory,
  value: string,
  fallback?: string
): string {
  const path = `common.${category}.${value}`;
  return resolvePath(DICTIONARIES[locale], path) ?? resolvePath(en, path) ?? fallback ?? value;
}

export function getLocaleDir(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
