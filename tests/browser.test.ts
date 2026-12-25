import { describe, expect, it } from 'vitest';
import { onlyOurs } from '../src/input/browser';
import { keyName } from '../src/settings/keys';

/** `Ctrl+Shift+R` as the key press a browser reports. */
function ours(combo: string): boolean {
  const parts = combo.split('+');
  const key = parts.pop()!;
  const down = (name: string) => parts.includes(name);
  return onlyOurs({ ctrlKey: down('Ctrl'), metaKey: down('Cmd'), altKey: down('Alt'), shiftKey: down('Shift') }, keyName({ key, code: '' }));
}

describe('the keys a match keeps from the browser', () => {
  it('are all that would load the page again, leave it, or open something over it', () => {
    const keys = ['F5', 'Ctrl+F5', 'Shift+F5', 'F2', 'F6', 'F7', 'F10', 'Backspace', 'Tab', 'Enter', ' ', '/', "'", 'ArrowUp', 'Alt', 'Alt+ArrowLeft', 'Alt+d', 'Cmd+ArrowLeft',
      'Ctrl+s', 'Ctrl+p', 'Ctrl+d', 'Ctrl+f', 'Ctrl+h', 'Ctrl+o', 'Ctrl+u', 'Ctrl+a', 'Cmd+s', 'Ctrl+w', 'Ctrl+t', 'Ctrl+1', 'Cmd+0'];
    expect(keys.filter((k) => !ours(k))).toEqual([]);
  });

  it('but not full screen, the developer tools, loading again (it asks first), copying and the size of the page', () => {
    const keys = ['F11', 'F12', 'Ctrl+Shift+i', 'Cmd+Alt+i', 'Ctrl+r', 'Ctrl+Shift+r', 'Ctrl+c', 'Ctrl+-', 'Alt+F4', 'Control', 'Shift', 'Meta'];
    expect(keys.filter(ours)).toEqual([]);
  });

  it('and never a character that needs Ctrl and Alt, as on many European keyboards', () => {
    expect(ours('Ctrl+Alt+@')).toBe(false);
  });
});
