import { describe, expect, it } from 'vitest';
import { keyOf } from '../src/input/input';

describe('hotkeys on any keyboard', () => {
  it('ignores Caps Lock and Shift for letters', () => {
    expect(keyOf({ key: 'A', code: 'KeyA' })).toBe('a');
  });
  it('reads the number row by position, so French keyboards need no Shift', () => {
    expect(keyOf({ key: '&', code: 'Digit1' })).toBe('1');
    expect(keyOf({ key: '!', code: 'Digit1' })).toBe('1');
    expect(keyOf({ key: '5', code: 'Numpad5' })).toBe('5');
  });
  it('follows the printed letter on Latin layouts and the position on others', () => {
    expect(keyOf({ key: 'q', code: 'KeyA' })).toBe('q'); // French
    expect(keyOf({ key: 'ф', code: 'KeyA' })).toBe('a'); // Russian
  });
  it('leaves named keys alone', () => {
    expect(keyOf({ key: 'Escape', code: 'Escape' })).toBe('Escape');
    expect(keyOf({ key: ' ', code: 'Space' })).toBe(' ');
  });
});
