import { describe, expect, it } from 'vitest';
import { UT } from '../src/config';
import { hits, readable } from '../src/ui/decals';

describe('what is painted on the armor of a soldier', () => {
  it('is a stroke for each destroyed building, until the place is full', () => {
    expect(hits(UT.Trooper, 0, false)).toBeNull();
    expect(hits(UT.Trooper, 7, false)!.id).not.toBe(hits(UT.Trooper, 8, false)!.id);
    // the same name, so the picture is not painted again
    expect(hits(UT.Trooper, 20, false)!.id).toBe(hits(UT.Trooper, 45, false)!.id);
  });

  it('is not for armor that has no place for it', () => {
    expect(hits(UT.Trooper, 7, true)).toBeNull();
    expect(readable(UT.Trooper, true)).toBeNull();
    for (const type of [UT.Builder, UT.Howitzer]) expect(hits(type, 7, false)).toBeNull();
  });
});
