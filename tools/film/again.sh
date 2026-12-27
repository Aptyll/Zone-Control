#!/usr/bin/env bash
# Brings the landing page up to date with the game as it is in this folder: builds it, films, encodes, takes the pictures,
# and puts old and new side by side, so that one look tells whether everything came out right.
# Usage: tools/film/again.sh [what ...]
#   what: hero, story, trooper, raider, brute, sniper, nuke or army for a film, or the name of a picture (see pictures.cjs).
#   Without a name it makes everything, which takes about an hour and a half on four cores without a graphics card.
#   env: WORK=<folder> keeps the films there. Started again with the same folder, it does not film what is already in it.
# Guide: docs/visuals/landing.md
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p "${WORK:=$(mktemp -d)}"
work=$(cd "$WORK" && pwd)
[ $# -gt 0 ] || set -- hero story nuke army trooper raider brute sniper board teams ffa buy-bunker buy-elite buy-howitzer buy-turret buy-shield buy-depot skins share

films=() scenes=() pictures=()
for name in "$@"; do
  case $name in
    story) films+=(story); scenes+=(won place clash send start made) ;;
    hero | trooper | raider | brute | sniper | nuke | army) films+=("$name"); scenes+=("$name") ;;
    *) pictures+=("$name") ;;
  esac
done

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
vite=node_modules/.bin/vite
for port in 5298 5299; do
  ! curl -s -o /dev/null "http://localhost:$port/" || { echo "Something else is running on port $port, and this would film it. Stop it first." >&2; exit 1; }
done
"$vite" build --outDir "$work/game" --emptyOutDir --logLevel error
"$vite" preview --outDir "$work/game" --port 5299 --strictPort --bypass-lock > /dev/null &
"$vite" --port 5298 --strictPort --bypass-lock > /dev/null &
until curl -sf -o /dev/null http://localhost:5299/play && curl -sf -o /dev/null http://localhost:5298/; do
  [ "$(jobs -pr | wc -l)" -eq 2 ] || exit 1 # one of them could not start, and has said why
  sleep 0.5
done

if [ ${#films[@]} -gt 0 ]; then
  # three at a time, each with one browser, and nothing is encoded meanwhile
  for scene in "${scenes[@]}"; do [ -f "$work/$scene.mkv" ] || echo "$scene"; done |
    WORKERS=1 xargs -r -P 3 -I{} node tools/film/film.cjs http://localhost:5299 "$work" {}
  tools/film/encode.sh "$work" "${films[@]}"
fi
[ ${#pictures[@]} -eq 0 ] || node tools/film/pictures.cjs http://localhost:5298 http://localhost:5299 "${pictures[@]}"

# old on the left, new on the right: four moments of every film, and every picture
media=src/landing/media
rm -rf "$work/compare" && mkdir -p "$work/compare"
pair() { # <name> <old file> <new file> [second]
  local at=(${4:+-ss "$4"}) # a picture has no seconds to go to
  ffmpeg -y -loglevel error "${at[@]}" -i "$2" "${at[@]}" -i "$3" -frames:v 1 -update 1 -q:v 3 -filter_complex '[0:v]scale=-2:360[a];[1:v]scale=-2:360[b];[a][b]hstack' "$work/compare/$1.jpg"
}
for name in "${films[@]}"; do
  git show "HEAD:$media/$name.mp4" > "$work/compare/old.mp4"
  length=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$work/compare/old.mp4")
  for part in 1 3 5 7; do pair "$name-$part" "$work/compare/old.mp4" "$media/$name.mp4" "$(awk "BEGIN { print $length * $part / 8 }")"; done
  rm "$work/compare/old.mp4"
done
for file in $(git diff --name-only -- "$media/*.jpg" public/share.jpg); do
  git show "HEAD:$file" > "$work/compare/old.jpg"
  pair "$(basename "$file" .jpg)" "$work/compare/old.jpg" "$file"
  rm "$work/compare/old.jpg"
done
echo "Films in $work, old and new side by side in $work/compare"
