import { useEffect, useRef } from 'react';
import { shortcutFor } from '../shared/lib/shortcuts/shortcut-for';

export function Shortcuts() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (dialog.current?.open) return;
      const shortcut = shortcutFor(event);
      if (shortcut === 'help') dialog.current?.showModal();
      if (shortcut === 'search') {
        const field = document.querySelector<HTMLElement>('main .search input, main .filters input:not([type])');
        if (!field || !field.offsetParent) return;
        event.preventDefault();
        field.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <dialog ref={dialog} className="shortcuts" aria-labelledby="shortcuts-title">
      <h2 id="shortcuts-title">Keyboard shortcuts</h2>
      <dl>
        <dt><kbd>/</kbd></dt><dd>Go to the search or scan field</dd>
        <dt><kbd>?</kbd></dt><dd>Show this list</dd>
        <dt><kbd>Esc</kbd></dt><dd>Close this list</dd>
      </dl>
      <form method="dialog"><button className="btn">Close</button></form>
    </dialog>
  );
}
