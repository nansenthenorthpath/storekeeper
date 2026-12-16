export type Shortcut = 'search' | 'help';

export function shortcutFor(event: KeyboardEvent): Shortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const target = event.target as HTMLElement | null;
  if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return null;
  if (event.key === '/') return 'search';
  if (event.key === '?') return 'help';
  return null;
}
