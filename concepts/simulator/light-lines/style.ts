/** Every look number of the Light Lines concept. */
export const LOOK = {
  pitchDeg: 60,
  background: '#050609',
  exposure: 1.0,
  key: { from: [-0.62, 1, 0.42] as [number, number, number], color: '#f1f5ff', intensity: 2.7 },
  ambient: 0.42,
  floor: {
    /** Satin panel color per ring, outer to center: one small step lighter each. */
    ring: ['#1f2327', '#25292e', '#2b3035', '#34393f'],
    /** How much lighter the inlaid lines and the unit symbol are than their own panel. */
    lineLift: 0.66,
    symbolLift: 0.8,
    lineWidth: 0.07,
    seam: 0.17,
    border: '#0d1014',
    borderWidth: 3.2,
    bay: '#14171c',
    reflect: 0.34,
    /** Team line on the edge of a tile that holds a bunker. */
    heldLine: 0.42,
  },
  bunker: { shell: '#414852', trim: '#1a1e24', roofGain: 0.5, deck: '#59616c', light: '#dfeaff' },
};
