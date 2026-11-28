// Hybrid palette. Every color in the concept comes from here so the look can be re-themed in one place.
//
// Rule of the look (Noah, 2026-11-28): muted surroundings, so the team colors carry the contrast.
// The board is dark and low in saturation; only team colors, crystals, shots and the nuke warning
// are allowed to be saturated, and only shots and the nuke warning are allowed to glow.

// Board tiles: the game's own ring colors (src/render/palette.ts GROUND.ring, PR 18), outer to center:
// cool slate, steel teal, warm plum, bronze. Each ring also gets its own surface material in the
// ground shader (stone grain, brushed steel, plated, tread plate), so tile type reads through
// material and tone, not loud color.
export const GROUND = {
  void: '#05070B',
  ring: ['#151c28', '#1d2a32', '#392f39', '#54452f'],
  ringLine: ['#46597a', '#5d8c98', '#b08a9c', '#f2dcab'],
  bay: '#0d1118',
  groove: '#07090D',
  frame: '#1A212C',
  frameTop: '#2A3341',
  scorch: '#07090C',
};

// Team colors: the proposed set from open decision V4 (blue, orange, pink, yellow, red kept for danger),
// pulled slightly toward muted so they read as painted pieces, not lights.
// top: lit top face, side: about 42% for shaded sides, light: the rim / outline color.
export const TEAMS = [
  { name: 'You', top: '#4AA8F0', side: '#1F4767', light: '#8FCBFF' },
  { name: 'Orange', top: '#F0962A', side: '#663F10', light: '#FFC27A' },
  { name: 'Pink', top: '#DC7BB8', side: '#5C334C', light: '#F2B3DA' },
  { name: 'Yellow', top: '#E6D44E', side: '#5F581F', light: '#F5EB98' },
];

export const ACCENT = {
  danger: '#FF4040',
  mineral: '#F5CF4C',
  hitFlash: '#FFFFFF',
  nukeCore: '#FFF0C4',
  nukeFire: '#FF7A2E',
  slow: '#9BE8FF',
  shield: '#7CF5D0',
  neutral: '#8A93A6',
  holo: '#6FD6CF', // the HUD and holo overlay accent (teal)
};

// Blue 50, red 100, purple 250.
export const CRYSTAL = [
  { color: '#58C7FF', value: 50, size: 1.0 },
  { color: '#FF5A6E', value: 100, size: 1.1 },
  { color: '#B57BFF', value: 250, size: 1.5 },
];

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
