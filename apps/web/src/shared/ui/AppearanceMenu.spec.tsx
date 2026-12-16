import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { AppearanceMenu } from './AppearanceMenu';

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = true;
  localStorage.clear();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never;
  render(<AppearanceMenu />);
  fireEvent.click(screen.getByRole('button', { name: 'Appearance' }));
});
afterEach(cleanup);

describe('AppearanceMenu', () => {
  it('offers the three themes as one segmented choice', () => {
    expect(screen.getByRole('group', { name: 'Theme' })).not.toBeNull();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'System' }).checked).toBe(true);
  });

  it('opens from an icon button that still has a name', () => {
    const trigger = screen.getByRole('button', { name: 'Appearance' });
    expect(trigger.textContent).toBe('');
    expect(trigger.querySelector('svg')).not.toBeNull();
  });

  it('applies and stores a theme at once', () => {
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('storekeeper.theme')).toBe('dark');
  });

  it('draws one sliding thumb per group, under the selected option', () => {
    const thumbs = () => [...document.querySelectorAll('.thumb')].map((thumb) => thumb.parentElement?.textContent);
    expect(thumbs()).toEqual(['System', 'Glass']);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(thumbs()).toEqual(['Dark', 'Glass']);
  });

  it('applies and stores a surface at once', () => {
    fireEvent.click(screen.getByRole('radio', { name: 'Solid' }));
    expect(document.documentElement.dataset.surface).toBe('solid');
    expect(localStorage.getItem('storekeeper.surface')).toBe('solid');
  });
});
