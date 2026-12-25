import { BRAND } from '../brand';
import { pictureEl } from '../collection';
import type { Menu } from '../menu/menu';
import { makeCopy, readCopy, type CopyLook } from './copy';
import { playingSince } from './profile';
import { canKeep } from './saved';
import { count } from './text';

/** Saving a copy of the profile as a file, and loading one. */

const TOO_LARGE = 30e6; // bytes; a copy has at most two million
const WHAT_FOR = 'A file with your name, matches, collection and settings. Load it on another computer, or here if your profile gets lost.';
const longDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Safari, and every browser on an iPhone, deletes what a page has stored after seven days of use without a click there:
 * https://webkit.org/tracking-prevention/#the-7-day-cap-on-all-script-writeable-storage
 */
const forgets = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent);

function download(file: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The foot of the player's card: where the profile is kept, and the way to a copy of it. */
export function copyFoot(menu: Menu): (host: HTMLElement) => void {
  let note = '';
  return function draw(host) {
    const where = !canKeep() ? 'This browser does not let the game save anything, so your profile is gone when you close the page.'
      : forgets() ? 'Your profile is kept in this browser, which deletes it when you have not played for a week. Save a copy now and then.'
        : 'Your profile is kept in this browser.';
    host.innerHTML = `<p class="small muted">${note || `Playing since ${playingSince().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}. ${where}`}</p>
      <button class="link-btn"${note ? '' : ` data-tip="${WHAT_FOR}"`}>Save a copy</button><button class="link-btn">Load a copy</button>`;
    const [save, load] = host.querySelectorAll('button');
    save.addEventListener('click', () => {
      const { file, text } = makeCopy();
      download(file, text);
      note = `Saved to your downloads as <b>${file}</b>`;
      draw(host);
    });
    load.addEventListener('click', () => openCopy(menu, (copy) => {
      note = copy.fresh ? `Loaded. ${count(copy.fresh, 'match', 'matches')} came with it.` : 'Loaded.';
    }));
  };
}

/** Lets the player pick a file, and shows what is in it before anything changes. `before` runs just before it is loaded. */
export function openCopy(menu: Menu, before: (copy: CopyLook) => void = () => {}): void {
  document.getElementById('copy-file')?.remove(); // of a choice that was cancelled
  const input = document.createElement('input');
  input.id = 'copy-file';
  input.type = 'file';
  input.accept = '.json,application/json';
  input.hidden = true;
  document.body.append(input); // Safari can forget one that is not part of the page while the player is still choosing
  input.addEventListener('change', async () => {
    input.remove();
    const file = input.files?.[0];
    if (!file) return;
    const found = file.size > TOO_LARGE ? 'wrong' : readCopy(await file.text());
    menu.layer((host, close) => {
      host.classList.add('copy-layer');
      host.innerHTML = '<section class="plate copy-card"></section>';
      const card = host.firstElementChild as HTMLElement;
      if (typeof found === 'string') problem(card, found, () => openCopy(menu, before), close);
      else offer(card, found, () => before(found), close);
      card.querySelector('button')!.focus();
    });
  });
  input.click();
}

function problem(card: HTMLElement, what: 'newer' | 'wrong', again: () => void, close: () => void): void {
  card.innerHTML = what === 'newer'
    ? '<h2>This copy is newer than this page</h2><p class="muted">Refresh the page to get the newest version of the game. Then load the copy again.</p><div class="screen-actions"><button class="big-btn">Refresh</button><button class="ghost-btn">Cancel</button></div>'
    : `<h2>This is not a copy of a profile</h2><p class="muted">Look for a file that starts with "${BRAND.name.toLowerCase()}" and ends with ".json".</p><div class="screen-actions"><button class="big-btn">Choose another file</button><button class="ghost-btn">Cancel</button></div>`;
  card.querySelector('.big-btn')!.addEventListener('click', () => {
    close();
    if (what === 'newer') location.reload();
    else again();
  });
  card.querySelector('.ghost-btn')!.addEventListener('click', close);
}

function offer(card: HTMLElement, copy: CopyLook, before: () => void, close: () => void): void {
  const stays = copy.fresh === copy.matches ? '' : copy.fresh ? `${count(copy.fresh, 'match is', 'matches are')} new in this browser.` : 'All of its matches are already in this browser.';
  card.innerHTML = `<h2></h2><p>Level ${copy.level}, ${count(copy.matches, 'match', 'matches')}</p><p class="muted">Saved on ${longDate(new Date(copy.at))}. ${stays}</p>
    <div class="screen-actions"><button class="big-btn">Load this profile</button><button class="ghost-btn">Cancel</button></div>
    <p class="muted small">Nothing you have in this browser gets lost.</p>`;
  card.prepend(pictureEl(copy.picture, 128));
  card.querySelector('h2')!.textContent = copy.name;
  card.querySelector('.big-btn')!.addEventListener('click', () => {
    before();
    copy.load();
    close();
  });
  card.querySelector('.ghost-btn')!.addEventListener('click', close);
}
