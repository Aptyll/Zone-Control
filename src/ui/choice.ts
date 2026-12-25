const STEP: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** In a row of choices the arrow keys go to the next one and choose it. False when the key was meant for something else. */
export function arrowChoice(e: KeyboardEvent): boolean {
  const now = document.activeElement as HTMLElement | null;
  const row = now?.closest('[role="radiogroup"]');
  if (!row || !(e.key in STEP) || e.altKey || e.ctrlKey || e.metaKey) return false;
  const all = [...row.querySelectorAll<HTMLElement>('[role="radio"]')];
  const next = all[(all.indexOf(now!) + STEP[e.key] + all.length) % all.length];
  next.focus();
  next.click();
  e.preventDefault();
  return true;
}

/** Marks the choice that is made. Tab goes from row to row, so only that one can be reached with it. */
export function markChoice(b: HTMLElement, on: boolean): void {
  b.setAttribute('aria-checked', String(on));
  b.tabIndex = on ? 0 : -1;
}
