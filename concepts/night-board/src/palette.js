// Night Board palette, taken from docs/visuals/art-direction.md section 6.
// Every color in the concept comes from here so the look can be re-themed in one place.

export const GROUND = {
  void: '#0B0F15',
  ring: ['#18202A', '#172830', '#20233A', '#2D2438'], // outer, second, third, center
  ringLine: ['#3A6EA8', '#2FD3C4', '#9A7BFF', '#FFB347'],
  scorch: '#0A0D12',
  boardSide: '#0E131B',
};

// Team top face, side face (42%), light edge (145%).
export const TEAMS = [
  { name: 'You', top: '#4DB3FF', side: '#204B6B', light: '#9DD4FF' },
  { name: 'Orange', top: '#FF9F1C', side: '#6B420B', light: '#FFCA80' },
  { name: 'Pink', top: '#E67FC0', side: '#603550', light: '#F1B8DC' },
  { name: 'Yellow', top: '#F2E24C', side: '#655E1F', light: '#F8EF9C' },
];

export const ACCENT = {
  danger: '#FF3B3B',
  mineral: '#FFD54A',
  hitFlash: '#FFFFFF',
  nukeCore: '#FFF3C4',
  nukeFire: '#FF7A2E',
  slow: '#9BE8FF',
  shield: '#7CF5D0',
  neutral: '#8A93A6',
};

// Blue 50, red 100, purple 250.
export const CRYSTAL = [
  { color: '#58C7FF', value: 50, size: 1.0 },
  { color: '#FF5A6E', value: 100, size: 1.1 },
  { color: '#B57BFF', value: 250, size: 1.5 },
];

export const LIGHT = {
  key: '#FFE9C8',
  fill: '#6F8FBF',
};

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
