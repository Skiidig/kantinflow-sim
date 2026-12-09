export const THEME_STORAGE_KEY = 'kantinflow.theme';

export const THEME_META_COLORS = {
  light: '#F6F7F4',
  dark: '#141414',
};

export function normalizeTheme(value) {
  return value === 'dark' || value === 'light' ? value : null;
}

export function readStoredTheme(storage = globalThis.localStorage) {
  try {
    return normalizeTheme(storage?.getItem?.(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function getSystemTheme(matchMediaFn = globalThis.matchMedia) {
  try {
    return matchMediaFn?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function resolveInitialTheme({
  storage = globalThis.localStorage,
  matchMedia = globalThis.matchMedia,
} = {}) {
  return readStoredTheme(storage) ?? getSystemTheme(matchMedia);
}

export function persistTheme(theme, storage = globalThis.localStorage) {
  const normalized = normalizeTheme(theme);
  if (!normalized) return false;
  try {
    storage?.setItem?.(THEME_STORAGE_KEY, normalized);
    return true;
  } catch {
    return false;
  }
}

export function applyTheme(theme, doc = globalThis.document) {
  const normalized = normalizeTheme(theme) ?? 'light';
  const root = doc?.documentElement;
  if (root) {
    root.dataset.theme = normalized;
    root.style.colorScheme = normalized;
  }

  const themeColorMeta = doc?.querySelector?.('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', THEME_META_COLORS[normalized]);
  }

  const colorSchemeMeta = doc?.querySelector?.('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', normalized);
  }

  return normalized;
}
