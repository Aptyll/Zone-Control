import { choice, slider, toggle } from './store';

/**
 * Every player setting, in the order the settings screen shows them. The defaults have to be right for a new player:
 * nobody should need to open that screen before a first match.
 */

export const interfaceSize = choice({
  id: 'interfaceSize',
  section: 'display',
  label: 'Interface size',
  hint: 'Automatic fits the panels and text to your window.',
  default: 'auto',
  options: [
    { value: 'auto', label: 'Automatic' },
    { value: '0.85', label: 'Small' },
    { value: '1', label: 'Medium' },
    { value: '1.25', label: 'Large' },
    { value: '1.5', label: 'Largest' },
  ],
});

export const healthBars = choice({
  id: 'healthBars',
  section: 'display',
  label: 'Soldier health bars',
  hint: 'Bunkers always show theirs.',
  default: 'damaged',
  options: [
    { value: 'damaged', label: 'When hurt' },
    { value: 'always', label: 'Always' },
    { value: 'never', label: 'Never' },
  ],
});

export const cameraSpeed = slider({
  id: 'cameraSpeed', section: 'camera', label: 'Camera speed', hint: 'For the arrow keys and the screen edges.', default: 1, min: 0.4, max: 2.5, step: 0.1,
});

export const edgeScroll = toggle({
  id: 'edgeScroll', section: 'camera', label: 'Move the camera at the screen edges', hint: 'Touch an edge of the window with the mouse to look that way.', default: true,
});

export const zoomSpeed = slider({
  id: 'zoomSpeed', section: 'camera', label: 'Zoom speed', hint: 'For the mouse wheel.', default: 1, min: 0.4, max: 2.5, step: 0.1,
});

export const screenShake = toggle({
  id: 'screenShake',
  section: 'access',
  label: 'Screen shake',
  hint: 'Big explosions shake the view.',
  // off from the start for people whose system asks for less motion
  default: !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches),
});
