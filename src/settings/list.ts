import { MODES } from '../config';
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

export const graphicsQuality = choice({
  id: 'graphicsQuality',
  section: 'display',
  label: 'Graphics quality',
  hint: 'Automatic is High, and steps down only if a match runs slowly.',
  default: 'auto',
  options: [
    { value: 'auto', label: 'Automatic' },
    { value: 'high', label: 'High' },
    { value: 'medium', label: 'Medium' },
    { value: 'low', label: 'Low' },
  ],
  // the simple renderer has only one quality
  available: () => document.getElementById('game-gl') !== null,
});

export const showFrameRate = toggle({
  id: 'showFrameRate', section: 'display', label: 'Show frame rate', hint: 'Also with F3.', default: false,
});

export const tips = toggle({
  id: 'tips', section: 'game', label: 'Tips', hint: 'Short advice during a match, and what things are when the mouse rests on them.', default: true,
});

export const healthBars = choice({
  id: 'healthBars',
  section: 'game',
  label: 'Health bars',
  hint: 'Buildings show theirs whenever they are hurt, selected or under the mouse.',
  default: 'damaged',
  options: [
    { value: 'damaged', label: 'When hurt' },
    { value: 'always', label: 'Always' },
    { value: 'never', label: 'Never' },
  ],
});

export const cameraSpeed = slider({
  id: 'cameraSpeed', section: 'game', label: 'Camera speed', hint: 'For the arrow keys and the screen edges.', default: 1, min: 0.4, max: 2.5, step: 0.1,
});

export const edgeScroll = toggle({
  id: 'edgeScroll', section: 'game', label: 'Move the camera at the screen edges', hint: 'Touch an edge of the window with the mouse to look that way.', default: true,
});

export const zoomSpeed = slider({
  id: 'zoomSpeed', section: 'game', label: 'Zoom speed', hint: 'For the mouse wheel and a trackpad.', default: 1, min: 0.4, max: 2.5, step: 0.1,
});

export const soundOn = toggle({ id: 'soundOn', section: 'sound', label: 'Sound', default: true });

/** Volumes are 0 to 1. The default is where everything was balanced, so there is room to go louder. */
export const musicVolume = slider({ id: 'musicVolume', section: 'sound', label: 'Music', default: 0.7, min: 0, max: 1, step: 0.05 });

export const effectsVolume = slider({
  id: 'effectsVolume', section: 'sound', label: 'Effects', hint: 'Weapons, blasts, warnings and clicks.', default: 0.7, min: 0, max: 1, step: 0.05,
});

export const teamColors = choice({
  id: 'teamColors',
  section: 'access',
  label: 'Player colors',
  hint: 'The second set stays apart for every common kind of color blindness.',
  default: 'standard',
  options: [
    { value: 'standard', label: 'Standard', colors: MODES.teams.colors },
    { value: 'safe', label: 'Color-blind friendly', colors: MODES.teams.safeColors },
  ],
});

export const screenShake = toggle({
  id: 'screenShake',
  section: 'access',
  label: 'Screen shake',
  hint: 'Big explosions shake the view.',
  // off from the start for people whose system asks for less motion
  default: !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches),
});
