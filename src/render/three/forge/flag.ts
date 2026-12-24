/**
 * Opt-in switch for the older "forge" battlefield: the Harrow Quarry map and the Howitzer's deployable
 * siege mode. Open the game with `?art=forge` to see it. Without it the game uses the Light Lines arena.
 * The Blender-made units are the normal look in both. All of this needs the three.js renderer, so add
 * `&renderer=three` on machines without a GPU.
 */
export const FORGE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('art') === 'forge';
