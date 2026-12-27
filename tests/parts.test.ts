import { describe, expect, it } from 'vitest';
import { headline, inTwo, named, number, withNames } from '../src/ui/format';
import { MILESTONES } from '../src/profile/milestones';
import { Counter } from '../src/ui/parts';

const FRAME = 1 / 60;

/** Runs until the number stands still and returns every value it showed. */
function run(from: number, to: number): number[] {
  const e = { textContent: '' };
  const c = new Counter(e as unknown as HTMLElement);
  c.set(from, true);
  c.set(to);
  const seen: number[] = [];
  for (let i = 0; i < 120; i++) {
    c.frame(FRAME);
    seen.push(Number(e.textContent.replace(',', '')));
  }
  return seen;
}

describe('a message', () => {
  it('says first what happened', () => {
    expect(headline('Your Builder died. A new one comes free')).toEqual(['Your Builder died.', 'A new one comes free']);
    expect(headline('Howitzer ready, already deployed. {deploy} packs it up')).toEqual(['Howitzer ready, already deployed.', '{deploy} packs it up']);
    expect(headline('Aqua: On my way')).toEqual(['Aqua:', 'On my way']);
    expect(headline('Your bunker is under attack')).toEqual(['Your bunker is under attack', '']);
  });

  it('shows players by name, in their color, whatever letters that has', () => {
    const show = (text: string) => headline(text).map((part) => withNames(part, (id) => ['Aqua', 'Dr. <No>'][id], ['blue', 'red']));
    const no = '<i style="color: red">Dr. &#60;No&#62;</i>';
    expect(show(`${named(1)} is out`)).toEqual([`${no} is out`, '']);
    expect(show(`${named(1)}: I need more soldiers first`)).toEqual([`${no}:`, 'I need more soldiers first']);
    expect(show(`${named(1)} left. ${named(0)} commands both armies`)).toEqual([`${no} left.`, '<i style="color: blue">Aqua</i> commands both armies']);
    expect(show(`${named(1)} used a nuke! You lost 14 soldiers`)).toEqual([`${no} used a nuke!`, 'You lost 14 soldiers']);
  });
});

describe('a name beside a medal', () => {
  it('takes two lines only where it is long, as even as its words allow', () => {
    expect(inTwo('Room to grow')).toEqual(['Room to grow']);
    expect(inTwo('Lightning strike')).toEqual(['Lightning', 'strike']);
    expect(inTwo('Not one step back')).toEqual(['Not one', 'step back']);
    expect(inTwo('Unstoppableness')).toEqual(['Unstoppableness']);
  });

  it('leaves room for three of them in the results', () => {
    for (const { name } of MILESTONES) for (const line of inTwo(name)) expect(line.length, name).toBeLessThanOrEqual(12);
  });
});

describe('a number as the player reads it', () => {
  it('has a comma only where it would be too long without one', () => {
    expect([0, 65, 999.6, 1000, 9999.4].map(number)).toEqual(['0', '65', '1000', '1000', '9999']);
    expect([9999.5, 14335, 1234567].map(number)).toEqual(['10,000', '14,335', '1,234,567']);
    expect([-250, -12000].map(number)).toEqual(['-250', '-12,000']);
  });

  it('has a comma wherever the largest number of its column has one', () => {
    const column = (all: number[]) => all.map((n) => number(n, Math.max(...all)));
    expect(column([9120, 4860, 4260])).toEqual(['9120', '4860', '4260']);
    expect(column([14765, 7775, 6990, 0])).toEqual(['14,765', '7,775', '6,990', '0']);
  });
});

describe('a number that runs to its new value', () => {
  it('ends on the exact value and never goes past it or back', () => {
    for (const [from, to] of [[0, 5], [80, 492], [1299, 299], [99999, 0]]) {
      const seen = run(from, to);
      expect(seen.at(-1)).toBe(to);
      for (let i = 1; i < seen.length; i++) expect(Math.sign(seen[i] - seen[i - 1]) * Math.sign(to - from)).toBeGreaterThanOrEqual(0);
    }
  });

  it('is there within half a second, and sooner after a purchase', () => {
    const frames = (from: number, to: number) => run(from, to).indexOf(to) + 1;
    expect(frames(80, 492) * FRAME).toBeLessThan(0.5);
    expect(frames(492, 80)).toBeLessThan(frames(80, 492));
  });

  it('shows another match at once', () => {
    const e = { textContent: '' };
    new Counter(e as unknown as HTMLElement).set(50, true);
    expect(e.textContent).toBe('50');
  });
});
