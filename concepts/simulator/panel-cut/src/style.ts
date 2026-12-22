/** Every look number of the Panel Cut concept. */
export const LOOK = {
  exposure: 1.0,
  background: '#07090c',
  key: { color: '#fff4e6', intensity: 3.4, from: [-0.42, 1, 0.3] as [number, number, number] },
  sky: { top: '#aebfd2', side: '#3c4854', ground: '#15191e', panel: 2.4, intensity: 0.62 },
  /** One entry per ring, outer to center: Trooper, Raider, Brute, Sniper. Each is a small step lighter. */
  tiles: ['#262b31', '#2c3338', '#363a3f', '#454a50'],
  roughness: 0.78,
  /** How much lighter the faint unit symbol is than its tile. */
  symbol: 0.42,
  bay: '#1b2025',
  frame: '#14181c',
  outside: '#06080a',
  teamLine: 0.55,
};
