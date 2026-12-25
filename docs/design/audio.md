# Sound and music

Every sound and the music are computed by our own code when the page opens. There are no audio files and nothing to license: no samples, no third-party music, nothing from StarCraft II. It adds about 16 kB of code to the download, before compression.

**Rule:** the battlefield is noise and thumps, messages are clear notes. That is why a warning can be heard over a hundred guns.

**Nobody who made this could hear it.** It was built and checked by measuring: levels, spectrum, what covers what. Whether it sounds good is for people to say.

## Where things are

| File in `src/audio/` | What it does |
| --- | --- |
| `style.ts` | Every number: loudness, crowding, ducking, music levels. Tune here first |
| `recipes.ts` | How each sound is made |
| `music.ts` | The instruments, and the piece: chords, melody lines, form |
| `dsp.ts` | The synthesizer: tones, noise, filters, reverb. No browser code |
| `crowd.ts` | Which sounds may play when hundreds of guns fire |
| `engine.ts` | The mixing desk on Web Audio |
| `sfx.ts` | One method per game event. This is what the rest of the game calls |
| `worker.ts`, `library.ts` | Makes everything in the background, clicks first |

## What the player hears

| Event | Sound |
| --- | --- |
| Trooper, Raider, Brute, Sniper | Burst of three, two light zaps, one hollow thump, crack with air closing behind it. The same shapes as the shots on screen |
| Sentry turret, Howitzer driving, Howitzer dug in | Dry double tick, tank gun, deep boom with a long roll |
| Nuke | In view: a crack, a drop, seconds of rolling. Everything else steps back and sounds muffled for a moment. Elsewhere: the same, far away |
| Your building is under attack | Urgent rising pair, twice. Your partner's: once, soft |
| You lost a bunker | Three heavy notes going down |
| A player is out | A gong. The notes rise for an enemy, and fall twice for you or your partner |
| Upgrade, building done, elite bunker, nuke ready | Three quick glass notes, a clunk and two notes, the same with more on top, a rising hum |
| A signal between partners | Two wooden notes: up to attack, down to defend, level for the rest |
| Opening a crate | A heavy landing, a lock and boots on the ramp, slow steps under a low horn for something legendary, air as it leaves, and glass notes climbing over a warm fifth for the item that is kept |
| Army full | Two hollow knocks. Again only after the army shrank below 80% |

All notes are from D minor, the key of the music, so they never clash with it.

## Big fights

- Each sound has a shortest gap and a most-at-once (`MIX`). Every weapon has its own share, so one Sniper is heard among a hundred Troopers.
- The more guns fire, the quieter each shot, while a far-off roar takes over (`CROWD`).
- Only what the player can see is heard, panned by its place on screen and quieter when zoomed out. The exceptions are nukes and falling bunkers, which everyone is told about.
- One message plays at a time (`MESSAGE_RANK`). A more important one cuts in, others wait or are dropped. The world gets quieter under each.

## Music

A slow piece the game plays by itself, never the same twice: long chords, a few bell notes, long gaps. A heartbeat fades in while there is fighting on screen and leaves after it.

## Settings

`soundOn`, `musicVolume` and `effectsVolume` in `src/settings/list.ts`. 70% is where everything was balanced. With sound off or in a hidden tab the audio clock stands still, so it costs nothing.

## Add a sound

1. A recipe in `recipes.ts`. It comes out at full level by itself.
2. A line in `MIX`, and in `MESSAGE_RANK` if it is news.
3. A method in `sfx.ts`, called from `game.ts`.

## Checking a change

- `npx vitest run tests/audio.test.ts`: clean samples, weapons that differ, crowd limits.
- `node tools/audio-clips.cjs <folder>` (with `npm run dev`): records what a player would hear in the real game and prints how loud it is.
- `node tools/audio-video.cjs <folder>`: the same with a picture, for people to judge.
- `node tools/audio-e2e.cjs`: first click, mute, volume and pause in a real browser.

Recorded levels on 2026-12-25, average in LUFS: weapons one by one -24, messages -21, a battle -21 (its loudest 3 seconds -15), nuke scene -20 (-15), music alone -25. Highest peak -3.5 dB.

Not measured: the cost on a real player's computer. Rendering a battle took 12 to 25% of one core on the shared test machine.
