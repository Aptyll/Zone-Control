/**
 * Opt-in switch for the "forge" art set: detailed Blender-made units, board and siege tank.
 * Open the game with `?art=forge` to see it. Without it the default look is unchanged.
 * Forge art needs the three.js renderer, so add `&renderer=three` on machines without a GPU.
 */
export const FORGE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('art') === 'forge';
