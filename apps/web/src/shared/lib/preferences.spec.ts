import { applyPreferences, readPreferences, savePreferences } from './preferences';

const system = (dark: boolean) => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never;
};

beforeEach(() => {
  localStorage.clear();
  system(false);
});

describe('preferences', () => {
  it('defaults to the system theme and glass surfaces', () => {
    expect(readPreferences()).toEqual({ theme: 'system', surface: 'glass' });
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem('storekeeper.theme', 'neon');
    expect(readPreferences().theme).toBe('system');
  });

  it('persists a choice', () => {
    savePreferences({ theme: 'dark', surface: 'solid' });
    expect(readPreferences()).toEqual({ theme: 'dark', surface: 'solid' });
  });

  it.each([
    ['system', false, 'light'],
    ['system', true, 'dark'],
    ['light', true, 'light'],
    ['dark', false, 'dark'],
  ] as const)('theme %s with a dark system %s gives %s', (theme, dark, expected) => {
    system(dark);
    applyPreferences({ theme, surface: 'frosted' });
    expect(document.documentElement.dataset.theme).toBe(expected);
    expect(document.documentElement.dataset.surface).toBe('frosted');
  });
});
