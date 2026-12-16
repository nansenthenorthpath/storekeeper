import { shortcutFor } from './shortcut-for';

const press = (key: string, over: Partial<KeyboardEventInit> = {}, target: Element = document.body) => {
  const event = new KeyboardEvent('keydown', { key, ...over });
  Object.defineProperty(event, 'target', { value: target });
  return shortcutFor(event);
};

describe('shortcutFor', () => {
  it('maps / to search and ? to the shortcut list', () => {
    expect(press('/')).toBe('search');
    expect(press('?', { shiftKey: true })).toBe('help');
  });
  it.each(['input', 'textarea', 'select'])('does nothing while typing in a %s, so scans are safe', (tag) => {
    expect(press('/', {}, document.createElement(tag))).toBeNull();
    expect(press('?', {}, document.createElement(tag))).toBeNull();
  });
  it.each(['ctrlKey', 'metaKey', 'altKey'])('leaves %s combinations to the browser', (mod) => {
    expect(press('/', { [mod]: true })).toBeNull();
  });
  it('ignores other keys', () => {
    expect(press('7')).toBeNull();
    expect(press('Enter')).toBeNull();
  });
});
