#!/bin/bash
# Installs Firefox and WebKit, the engine of Safari, for tools/other-browsers.mjs. For Ubuntu, as root. Takes about a minute.
set -e -o pipefail
DIR=${1:-/opt/other-browsers}
CONDA=https://conda.anaconda.org/conda-forge/linux-64

apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends webkit2gtk-driver xvfb libgl1-mesa-dri libegl1 zstd unzip > /dev/null

# Firefox as Mozilla builds it, but packed by conda-forge: Ubuntu's own package only points to the snap store.
mkdir -p "$DIR" && cd "$DIR"
LIST=$(curl -sf --compressed $CONDA/current_repodata.json)
for NAME in firefox geckodriver; do
  FILE=$(node -e '
    const all = Object.entries(JSON.parse(require("fs").readFileSync(0))["packages.conda"]).filter(([, p]) => p.name === process.argv[1]);
    console.log(all.sort(([, a], [, b]) => b.timestamp - a.timestamp)[0][0]);' $NAME <<< "$LIST")
  rm -rf "$NAME" && mkdir "$NAME"
  curl -sf -o "$NAME/packed.conda" "$CONDA/$FILE"
  (cd "$NAME" && unzip -q packed.conda && tar --use-compress-program=unzstd -xf pkg-*.tar.zst && rm -f ./*.zst packed.conda)
  echo "$FILE"
done
dpkg-query -W -f '${Package} ${Version}\n' webkit2gtk-driver
