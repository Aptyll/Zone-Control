/**
 * What the landing page does beyond showing itself: films play while you look at them, the match film follows its
 * captions, the board lights the ring of every soldier, the nuke goes off when you ask for it, the four soldiers change
 * their skins, and the game downloads ahead while you read. Without this file the page still works, with still pictures. Guide: docs/visuals/landing.md
 */

const all = <T extends Element>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];
const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
/** Films start by themselves, unless the visitor's system asks for less motion or less data. */
let moving = !saver && !matchMedia('(prefers-reduced-motion: reduce)').matches;

const phone = matchMedia('(hover: none) and (pointer: coarse)').matches;

if (document.documentElement.classList.contains('back') && !phone) {
  import('./you').then(({ greet }) => greet(document.getElementById('you')!), () => { /* the page works without it */ });
}

// ---------- films ----------

/** "How a match goes", which tells only the step in full that its film shows (`short`), and that film. */
const story = document.querySelector<HTMLElement>('[data-story]')!;
const match = story.querySelector('video')!;
/** Whoever cannot see the film gets every step in full. */
const tellAll = () => story.classList.remove('short');

const inView = new Set<HTMLVideoElement>();

/** A phone that saves its battery starts films only when somebody taps, and every film needs a tap of its own. */
let refused = false;
function refuse(now: boolean): void {
  if (refused === now) return;
  refused = now;
  showMoving();
}

/** A film shows once it really plays. Until then, and in browsers that refuse to play it, its still stays up. */
function play(film: HTMLVideoElement): void {
  film.play().then(() => {
    film.classList.add('on');
    refuse(false);
  }, (e: DOMException) => {
    if (e.name === 'NotAllowedError') refuse(true);
    if (film === match && e.name !== 'AbortError') tellAll();
  });
}

/** Does this if the browser can play none of the film's files, now or as soon as that turns out. */
function withoutFilm(film: HTMLVideoElement, then: () => void): void {
  if (film.networkState === film.NETWORK_NO_SOURCE) then();
  else film.lastElementChild!.addEventListener('error', then);
}

function sync(): void {
  for (const film of all<HTMLVideoElement>('[data-film]')) {
    if (moving && inView.has(film)) play(film);
    else film.pause();
  }
}

const films = new IntersectionObserver((seen) => {
  for (const s of seen) {
    const film = s.target as HTMLVideoElement;
    if (s.isIntersecting) inView.add(film);
    else inView.delete(film);
  }
  sync();
}, { threshold: 0.2 });
all('[data-film]').forEach((film) => films.observe(film));

const filmsButton = document.getElementById('films')!;
function showMoving(): void {
  const on = moving && !refused;
  filmsButton.setAttribute('aria-pressed', String(!on));
  filmsButton.title = on ? 'Pause the films' : 'Play the films';
  filmsButton.setAttribute('aria-label', filmsButton.title);
  story.classList.toggle('short', on);
  withoutFilm(match, tellAll);
}
filmsButton.addEventListener('click', () => {
  if (refused) refused = false; // this is the tap that was missing
  else moving = !moving;
  showMoving();
  sync();
});
showMoving();
// the button is only at the top, so further down a tap on the picture does
addEventListener('touchend', (e) => {
  if (refused && !filmsButton.contains(e.target as Node)) sync();
}, { passive: true });

/** Does this again and again while at least half of the section is on the screen and things may move. */
function whileSeen(section: Element, ms: number, next: () => void): void {
  let timer = 0;
  new IntersectionObserver((seen) => {
    clearInterval(timer);
    if (seen[0].isIntersecting) timer = window.setInterval(() => moving && next(), ms);
  }, { threshold: 0.5 }).observe(section);
}

// ---------- how a match goes ----------

const moments = all<HTMLButtonElement>('[data-at]', story);
const starts = moments.map((m) => Number(m.dataset.at));
/** The film fades from one moment into the next, starting this long before the next one's mark. */
const FADE = 0.25;

function follow(): void {
  const t = match.currentTime;
  const now = starts.filter((s) => t >= s - FADE).length - 1;
  moments.forEach((m, i) => {
    const end = starts[i + 1] ?? match.duration;
    m.parentElement!.classList.toggle('on', i === now);
    m.style.setProperty('--p', i === now ? Math.min(1, Math.max(0, (t - starts[i]) / (end - FADE - starts[i]))).toFixed(3) : '0');
  });
  if (!match.paused) requestAnimationFrame(follow);
}
match.addEventListener('playing', follow);
match.addEventListener('seeked', () => {
  match.classList.add('on');
  if (match.paused) follow();
});
moments.forEach((m, i) => m.addEventListener('click', () => {
  const go = () => {
    match.currentTime = starts[i] + 0.01;
    if (moving) play(match);
  };
  if (match.readyState > 0) return go();
  match.addEventListener('loadedmetadata', go, { once: true });
  match.preload = 'auto';
  match.load();
}));
moments[0].parentElement!.classList.add('on');

// ---------- which ring makes which soldier ----------

const rings = document.querySelector<HTMLElement>('[data-rings]')!;
const soldiers = all('.soldiers li', rings);
const zones = all('.map g', rings);
/** How long each ring stays lit while nobody points at a soldier. */
const RING_MS = 2600;
let ring = 0;
let pointing = false;

function light(next: number): void {
  ring = next;
  for (const list of [soldiers, zones]) list.forEach((e, i) => e.classList.toggle('on', i === ring));
}
light(0);
for (const list of [soldiers, zones]) {
  list.forEach((e, i) => {
    e.addEventListener('pointerenter', () => {
      pointing = true;
      light(i);
    });
    e.addEventListener('pointerleave', () => (pointing = false));
  });
}
whileSeen(rings, RING_MS, () => {
  if (!pointing) light((ring + 1) % soldiers.length);
});

// ---------- the nuke ----------

const nuke = document.querySelector<HTMLElement>('[data-nuke]')!;
const blast = nuke.querySelector('video')!;
const launch = nuke.querySelector<HTMLButtonElement>('.launch')!;
/** When it lands in the film, how long before that a press of the button starts, and when the smoke is gone. */
const LANDS = 3;
const LEAD = 0.35;
const CLEAR = 5.4;
let launched = false;

function strike(from: number): void {
  const go = () => {
    blast.currentTime = from;
    play(blast);
  };
  if (blast.readyState > 0) return go();
  blast.addEventListener('loadedmetadata', go, { once: true });
  blast.preload = 'auto';
  blast.load();
}
/** Whoever cannot see the film gets the way into the game instead of a button that does nothing. */
withoutFilm(blast, () => nuke.classList.add('over', 'still'));
all('.launch, .again', nuke).forEach((b) => b.addEventListener('click', () => {
  launched = true;
  strike(LANDS - LEAD);
}));
// Whoever watched it gets the next button. The old one stays until the smoke is gone, so nobody presses the new one by accident.
blast.addEventListener('timeupdate', () => {
  if (blast.currentTime < CLEAR || nuke.classList.contains('over')) return;
  const focused = document.activeElement === launch;
  nuke.classList.add('over');
  if (focused) nuke.querySelector<HTMLElement>('.again')!.focus({ preventScroll: true }); // the button they pressed is gone
});
new IntersectionObserver((seen) => {
  if (seen[0].isIntersecting) {
    if (moving && !launched) strike(0);
    else if (blast.currentTime && !blast.ended) play(blast); // the rest of what they left
    launched = true;
  } else if (!blast.paused) {
    blast.pause();
    launched = blast.currentTime > LANDS; // not seen yet: it comes again next time
  }
}, { threshold: 0.6 }).observe(nuke);

// ---------- skins ----------

const skins = document.querySelector<HTMLElement>('[data-skins]')!;
const swatches = all<HTMLButtonElement>('[data-skin]', skins);
const wall = skins.querySelector('.shot')!;
const looks = import.meta.glob<string>('./media/skin-*.{avif,jpg}', { eager: true, query: '?url', import: 'default' });
/** The page comes with the first look. The others download when the section comes near. */
const worn = new Map<string, HTMLPictureElement>([[swatches[0].dataset.skin!, wall.querySelector('picture')!]]);
/** How long each skin stays while nobody has picked one. */
const TURN_MS = 3600;
let picked = false;

function picture(skin: string): HTMLPictureElement {
  let made = worn.get(skin);
  if (!made) {
    made = document.createElement('picture');
    const file = (name: string) => looks[`./media/skin-${skin}${name}`];
    const source = (name: string, more: Partial<HTMLSourceElement>) => Object.assign(document.createElement('source'), { srcset: file(name), ...more });
    const upright = { media: '(max-aspect-ratio: 1/1)' }; // the same as for the first look, in index.html
    const avif = { type: 'image/avif' };
    made.append(source('-tall.avif', { ...upright, ...avif }), source('-tall.jpg', upright), source('.avif', avif), Object.assign(document.createElement('img'), { src: file('.jpg'), alt: '' }));
    worn.set(skin, made);
    wall.prepend(made); // under the one that shows
  }
  return made;
}

const chosen = () => swatches.findIndex((b) => b.getAttribute('aria-pressed') === 'true');

const press = (button: HTMLButtonElement) => swatches.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
let wanted = swatches[0];

/** The names change together with the picture. That one fades in on top of the old one, which only goes when it cannot be seen any more. */
async function wear(button: HTMLButtonElement): Promise<void> {
  wanted = button;
  const next = picture(button.dataset.skin!);
  await next.querySelector('img')!.decode().catch(() => { /* shows when it is there */ });
  if (wanted !== button) return; // somebody was faster
  press(button);
  document.getElementById('skin-name')!.textContent = button.getAttribute('aria-label');
  document.getElementById('place-name')!.textContent = button.dataset.place!;
  if (next !== wall.lastElementChild) wall.append(next);
  void next.offsetWidth;
  next.classList.add('on');
  next.ontransitionend = () => {
    for (const p of worn.values()) if (p !== wall.lastElementChild) p.classList.remove('on');
  };
}
wall.querySelector('picture')!.classList.add('on');
swatches.forEach((b) => b.addEventListener('click', () => {
  picked = true;
  press(b); // at once, so that the click is felt
  void wear(b);
}));
const ahead = new IntersectionObserver((seen) => {
  if (!seen[0].isIntersecting) return;
  ahead.disconnect();
  if (!saver) swatches.forEach((b) => picture(b.dataset.skin!));
}, { rootMargin: '700px' });
ahead.observe(skins);
whileSeen(skins, TURN_MS, () => {
  if (!picked) void wear(swatches[(chosen() + 1) % swatches.length]);
});

// ---------- the bar, and taking the link to a computer ----------

const bar = document.getElementById('bar')!;
new IntersectionObserver((seen) => bar.classList.toggle('on', !seen[0].isIntersecting), { rootMargin: '-80px 0px 0px' }).observe(document.getElementById('top')!);

const toast = document.getElementById('toast')!;
let toastTimer = 0;
function say(text: string): void {
  toast.textContent = text;
  toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('on'), 4000);
}
all('[data-send]').forEach((b) => b.addEventListener('click', async () => {
  const url = new URL('.', location.href).href;
  try {
    if (navigator.share) {
      await navigator.share({ title: document.title, url });
    } else {
      await navigator.clipboard.writeText(url);
      say('Link copied. Open it on your computer.');
    }
  } catch (err) {
    if ((err as Error).name !== 'AbortError') say(url);
  }
}));

// ---------- a head start ----------

/** Downloads the game's own code and the picture of its loading screen while the visitor reads, so that Play opens at once. */
async function fetchAhead(): Promise<void> {
  try {
    const page = await (await fetch('./play')).text();
    for (const [, href] of page.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:js|css|webp))"/g)) {
      document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href }));
    }
  } catch { /* only a head start: the game loads it again */ }
}
if (!saver && !phone) {
  const soon = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1500));
  addEventListener('load', () => soon(() => void fetchAhead()), { once: true });
}
