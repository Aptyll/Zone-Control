/**
 * What the landing page does beyond showing itself: films play while you look at them, the match film follows its
 * captions, the nuke goes off when you ask for it, the four soldiers change their skins, and the game downloads ahead
 * while you read. Without this file the page still works, with still pictures. Guide: docs/visuals/landing.md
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

const inView = new Set<HTMLVideoElement>();

/** A film shows once it really plays. Until then, and in browsers that refuse to play it, its still stays up. */
function play(film: HTMLVideoElement): void {
  film.play().then(() => film.classList.add('on'), () => { /* refused or stopped again: the still stays */ });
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
  filmsButton.setAttribute('aria-pressed', String(!moving));
  filmsButton.title = moving ? 'Pause the films' : 'Play the films';
  filmsButton.setAttribute('aria-label', filmsButton.title);
}
filmsButton.addEventListener('click', () => {
  moving = !moving;
  showMoving();
  sync();
});
showMoving();

// ---------- how a match goes ----------

const story = document.querySelector<HTMLElement>('[data-story]')!;
const match = story.querySelector('video')!;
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

// ---------- the nuke ----------

const nuke = document.querySelector<HTMLElement>('[data-nuke]')!;
const blast = nuke.querySelector('video')!;
const launch = nuke.querySelector<HTMLButtonElement>('.launch')!;
/** When it lands in the film, and how long before that a press of the button starts. */
const LANDS = 3;
const LEAD = 0.35;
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
const noFilm = () => nuke.classList.add('over', 'still');
if (blast.networkState === blast.NETWORK_NO_SOURCE) noFilm();
else blast.lastElementChild!.addEventListener('error', noFilm);
all('.launch, .again', nuke).forEach((b) => b.addEventListener('click', () => {
  launched = true;
  strike(LANDS - LEAD);
}));
blast.addEventListener('timeupdate', () => {
  if (blast.currentTime < LANDS || nuke.classList.contains('over')) return;
  const focused = document.activeElement === launch;
  nuke.classList.add('over');
  if (focused) nuke.querySelector<HTMLElement>('.again')!.focus({ preventScroll: true }); // the button they pressed is gone
});
new IntersectionObserver((seen) => {
  if (seen[0].isIntersecting) {
    if (moving && !launched) strike(0);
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
/** The page comes with the standard look. The others download when the section comes near. */
const worn = new Map<string, HTMLPictureElement>([['standard', wall.querySelector('picture')!]]);
/** How long each skin stays while nobody has picked one. */
const TURN_MS = 3600;
let picked = false;
let turning = 0;

function picture(skin: string): HTMLPictureElement {
  let made = worn.get(skin);
  if (!made) {
    made = document.createElement('picture');
    made.append(
      Object.assign(document.createElement('source'), { type: 'image/avif', srcset: looks[`./media/skin-${skin}.avif`] }),
      Object.assign(document.createElement('img'), { src: looks[`./media/skin-${skin}.jpg`], alt: '' }),
    );
    worn.set(skin, made);
    wall.prepend(made); // under the one that shows
  }
  return made;
}

const chosen = () => swatches.findIndex((b) => b.getAttribute('aria-pressed') === 'true');

/** The new picture fades in on top of the old one, which only goes when it cannot be seen any more. */
async function wear(button: HTMLButtonElement): Promise<void> {
  for (const b of swatches) b.setAttribute('aria-pressed', String(b === button));
  document.getElementById('skin-name')!.textContent = button.getAttribute('aria-label');
  document.getElementById('place-name')!.textContent = button.dataset.place!;
  const next = picture(button.dataset.skin!);
  await next.querySelector('img')!.decode().catch(() => { /* shows when it is there */ });
  if (swatches[chosen()] !== button) return; // somebody was faster
  if (next !== wall.lastElementChild) wall.append(next);
  void next.offsetWidth;
  next.classList.add('on');
  next.ontransitionend = () => {
    for (const p of worn.values()) if (p !== wall.lastElementChild) p.classList.remove('on');
  };
}
worn.get('standard')!.classList.add('on');
swatches.forEach((b) => b.addEventListener('click', () => {
  picked = true;
  void wear(b);
}));
const ahead = new IntersectionObserver((seen) => {
  if (!seen[0].isIntersecting) return;
  ahead.disconnect();
  if (!saver) swatches.forEach((b) => picture(b.dataset.skin!));
}, { rootMargin: '700px' });
ahead.observe(skins);
new IntersectionObserver((seen) => {
  clearInterval(turning);
  if (!seen[0].isIntersecting) return;
  turning = window.setInterval(() => {
    if (moving && !picked) void wear(swatches[(chosen() + 1) % swatches.length]);
  }, TURN_MS);
}, { threshold: 0.5 }).observe(skins);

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

/** Downloads the game's own code while the visitor reads, so that Play opens at once. */
async function fetchAhead(): Promise<void> {
  try {
    const page = await (await fetch('./play')).text();
    for (const [, href] of page.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.(?:js|css))"/g)) {
      document.head.append(Object.assign(document.createElement('link'), { rel: 'prefetch', href }));
    }
  } catch { /* only a head start: the game loads it again */ }
}
if (!saver && !phone) {
  const soon = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 1500));
  addEventListener('load', () => soon(() => void fetchAhead()), { once: true });
}
