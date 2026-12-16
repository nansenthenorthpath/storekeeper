export function flashLine(index: number): void {
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(`[data-line-index="${index}"]`);
    if (!row?.animate) return;
    const colour = getComputedStyle(row).getPropertyValue('--accent-soft').trim();
    row.animate([{ backgroundColor: colour }, { backgroundColor: 'transparent' }], { duration: 600, easing: 'ease-out' });
  });
}
