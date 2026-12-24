import type { Sfx, VolumeKey } from '../audio/sfx';

const SPEAKER = '<path class="body" d="M2 6h2.6L8 3v10L4.6 10H2z"/>';
const ICON = {
  on: `<svg viewBox="0 0 16 16">${SPEAKER}<path d="M10.4 5.8a3.2 3.2 0 0 1 0 4.4M12.4 3.8a6 6 0 0 1 0 8.4"/></svg>`,
  off: `<svg viewBox="0 0 16 16">${SPEAKER}<path d="M10.8 6l4 4M14.8 6l-4 4"/></svg>`,
  music: '<svg viewBox="0 0 16 16"><circle class="body" cx="4.6" cy="12" r="1.8"/><circle class="body" cx="11.6" cy="10.8" r="1.8"/><path d="M6.4 12V4l7-1.4v8.2"/></svg>',
  effects: '<svg viewBox="0 0 16 16"><path d="M8 1.8v3M8 11.2v3M1.8 8h3M11.2 8h3M3.6 3.6l2 2M10.4 10.4l2 2M12.4 3.6l-2 2M5.6 10.4l-2 2"/></svg>',
};
const ROWS: Array<[VolumeKey, string]> = [['music', 'Music'], ['effects', 'Effects']];

/** Turns a button into the speaker that mutes everything. */
export function speakerButton(button: HTMLElement, audio: () => Sfx | null): void {
  button.addEventListener('click', () => {
    audio()?.toggleMute();
    button.blur(); // or the space bar would press it again
    refreshSound(audio());
  });
  refreshSound(audio());
}

/** Fills `host` with the volume sliders and a mute button. Works in any menu, and in several at once. */
export function soundControls(host: HTMLElement, audio: () => Sfx | null): void {
  host.innerHTML = `<div class="vols">${ROWS.map(([key, name]) => `<label class="vol">${ICON[key]}<span>${name}</span><input type="range" min="0" max="100" data-vol="${key}"></label>`).join('')}
    <button class="mute"></button></div>`;
  host.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
    const key = input.dataset.vol as VolumeKey;
    input.addEventListener('input', () => {
      const a = audio();
      if (!a) return;
      if (a.muted) a.setMuted(false); // moving a slider means "I want to hear this"
      a.setVolume(key, Number(input.value) / 100);
      refreshSound(a);
    });
    // on release: one sound at the new level, and the keyboard goes back to the game
    input.addEventListener('change', () => {
      if (key === 'effects') audio()?.upgrade();
      input.blur();
    });
  });
  const mute = host.querySelector<HTMLButtonElement>('.mute')!;
  mute.addEventListener('click', () => {
    audio()?.toggleMute();
    mute.blur();
    refreshSound(audio());
  });
  refreshSound(audio());
}

/** Brings every speaker button and slider on the page in line with the settings. Call it after changing them elsewhere. */
export function refreshSound(a: Sfx | null): void {
  const muted = !!a?.muted;
  const button = document.getElementById('sound-btn');
  if (button) {
    button.innerHTML = muted ? ICON.off : ICON.on;
    button.classList.toggle('off', muted);
  }
  document.querySelectorAll('.vols').forEach((v) => v.classList.toggle('silent', muted));
  document.querySelectorAll('.vols .mute').forEach((b) => (b.textContent = muted ? 'Turn sound on (M)' : 'Mute all (M)'));
  if (a) document.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((i) => (i.value = String(Math.round(a.volume[i.dataset.vol as VolumeKey] * 100))));
}
