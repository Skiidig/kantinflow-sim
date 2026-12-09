import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  THEME_META_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  normalizeTheme,
  persistTheme,
  readStoredTheme,
  resolveInitialTheme,
} from './theme.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
  };
}

describe('theme helpers', () => {
  it('normalizes only valid light or dark values', () => {
    assert.equal(normalizeTheme('light'), 'light');
    assert.equal(normalizeTheme('dark'), 'dark');
    assert.equal(normalizeTheme('sepia'), null);
    assert.equal(normalizeTheme(null), null);
  });

  it('prefers stored theme over system preference', () => {
    const storage = createMemoryStorage({ [THEME_STORAGE_KEY]: 'dark' });
    const matchMedia = () => ({ matches: false });
    assert.equal(resolveInitialTheme({ storage, matchMedia }), 'dark');
  });

  it('falls back to system preference when storage is empty or invalid', () => {
    const emptyStorage = createMemoryStorage();
    assert.equal(
      resolveInitialTheme({ storage: emptyStorage, matchMedia: () => ({ matches: true }) }),
      'dark',
    );
    assert.equal(
      resolveInitialTheme({ storage: emptyStorage, matchMedia: () => ({ matches: false }) }),
      'light',
    );

    const invalidStorage = createMemoryStorage({ [THEME_STORAGE_KEY]: 'invalid' });
    assert.equal(
      resolveInitialTheme({ storage: invalidStorage, matchMedia: () => ({ matches: true }) }),
      'dark',
    );
  });

  it('persists only valid theme preference values', () => {
    const storage = createMemoryStorage();
    assert.equal(persistTheme('dark', storage), true);
    assert.equal(readStoredTheme(storage), 'dark');
    assert.equal(persistTheme('unknown', storage), false);
    assert.equal(readStoredTheme(storage), 'dark');
  });

  it('applies dataset, color-scheme, and meta attributes on document', () => {
    const attrs = {};
    const doc = {
      documentElement: { dataset: {}, style: {} },
      querySelector(selector) {
        return {
          setAttribute(name, value) {
            attrs[selector] = { name, value };
          },
        };
      },
    };

    const applied = applyTheme('dark', doc);
    assert.equal(applied, 'dark');
    assert.equal(doc.documentElement.dataset.theme, 'dark');
    assert.equal(doc.documentElement.style.colorScheme, 'dark');
    assert.equal(attrs['meta[name="theme-color"]'].value, THEME_META_COLORS.dark);
    assert.equal(attrs['meta[name="color-scheme"]'].value, 'dark');
  });
});
