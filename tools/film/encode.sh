#!/usr/bin/env bash
# Turns the films from film.cjs into the files the landing page serves. Guide: docs/visuals/landing.md
# Usage: tools/film/encode.sh <folder with the .mkv films> [film ...]
# Every film becomes AV1 (small, for most browsers), H.264 (for the rest), and a still that shows until it plays.
# Not while film.cjs runs: the AV1 encoder takes the whole processor, and pages then fail to load.
set -euo pipefail
from=$1; shift
to=$(dirname "$0")/../../src/landing/media
names=("$@"); [ $# -gt 0 ] || names=(hero story trooper raider brute sniper nuke army)
run() { ffmpeg -y -loglevel error "$@"; }

# out <name> <crf for AV1> <crf for H.264> <second of the still> <ffmpeg input and filter arguments, ending in the label [v]>
out() {
  local name=$1 av1=$2 avc=$3 still=$4; shift 4
  run "$@" -map '[v]' -c:v libx264 -preset veryfast -crf 6 -pix_fmt yuv444p "$from/$name.cut.mkv"
  run -i "$from/$name.cut.mkv" -c:v libsvtav1 -preset 5 -crf "$av1" -g 180 -svtav1-params tune=0 -pix_fmt yuv420p10le -movflags +faststart "$to/$name.av1.mp4" &
  run -i "$from/$name.cut.mkv" -c:v libx264 -preset slower -crf "$avc" -g 180 -pix_fmt yuv420p -movflags +faststart "$to/$name.mp4" &
  run -ss "$still" -i "$from/$name.cut.mkv" -frames:v 1 -c:v libaom-av1 -still-picture 1 -crf 27 -cpu-used 4 -pix_fmt yuv420p10le "$to/$name.avif"
  run -ss "$still" -i "$from/$name.cut.mkv" -frames:v 1 -q:v 4 "$to/$name.jpg"
  wait
  ls -l "$to/$name".* | awk '{ printf "%8.0f KB  %s\n", $5 / 1024, $9 }'
}

# loop <film> <seconds it lasts> <seconds of fade> <more filters>: the end fades into the beginning, so it runs without a jump
loop() {
  local film=$1 length=$2 fade=$3 more=$4
  args=(-i "$from/$film.mkv" -filter_complex "[0:v]trim=$fade:$length,setpts=PTS-STARTPTS[a];[0:v]trim=0:$fade,setpts=PTS-STARTPTS[b];[a][b]xfade=duration=$fade:offset=$(echo "$length - 2 * $fade" | bc),$more[v]")
}

for name in "${names[@]}"; do
  case $name in
    hero)
      loop hero 12.7 0.7 null; out hero 50 31 0 "${args[@]}"
      # phones held upright get the part where the armies meet
      loop hero 12.7 0.7 crop=1080:1080:727:0,scale=840:840:flags=lanczos; out hero-tall 49 31 0 "${args[@]}" ;;
    story)
      # Five parts of 6.5 seconds, the fourth made of two. Each fades into the next, and the last one back into the first.
      # The seconds at which they start are also in index.html (data-at).
      out story 42 25 0 -i "$from/start.mkv" -i "$from/send.mkv" -i "$from/clash.mkv" -i "$from/place.mkv" -i "$from/made.mkv" -i "$from/last.mkv" -filter_complex \
        "[0:v]split[s][e];[e]trim=0:0.5,setpts=PTS-STARTPTS[e2];[s][1:v]xfade=duration=0.5:offset=6[a];[a][2:v]xfade=duration=0.5:offset=12[b];[b][3:v]xfade=duration=0.5:offset=18[c];[c][4:v]xfade=duration=0.5:offset=21.5[d];[d][5:v]xfade=duration=0.5:offset=25[f];[f][e2]xfade=duration=0.5:offset=31,trim=0.5,setpts=PTS-STARTPTS[v]" ;;
    # seven of its steps take 182 frames, so its legs are where they were when it starts over; lines on the floor may fade
    raider) loop raider 6.46667 0.4 null; out raider 38 26 0.85 "${args[@]}" ;;
    trooper | brute | sniper) loop "$name" 7 0.8 null; out "$name" 38 26 1 "${args[@]}" ;;
    army) loop army 9 1 null; out army 44 29 0 "${args[@]}" ;;
    nuke) out nuke 47 29 0 -i "$from/nuke.mkv" -filter_complex '[0:v]null[v]' ;;
  esac
done
