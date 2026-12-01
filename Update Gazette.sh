#!/bin/sh
# Name: Update Gazette
# Author: Sofi
#
# Put this file in the Kindle's "documents" folder. It shows up in your library;
# tap it while on wifi to install or update the Gazette app and download today's edition.

BASE="https://sofiyatuss.github.io/gazette"
FILES="index.html style.css app.js words.js config.js manifest.json icon.png edition.js evaluate.html"

APPDIR=""
for d in /mnt/us/apps /mnt/us/mesquito/apps /mnt/us/kwebbrew/apps; do
  if [ -d "$d" ]; then APPDIR="$d/com.sofi.gazette"; break; fi
done
if [ -z "$APPDIR" ]; then
  echo "Couldn't find Mesquito's apps folder."
  echo "Install Mesquito first, then run this again."
  exit 1
fi
mkdir -p "$APPDIR"

get() {
  curl -fsSL -o "$2" "$1" 2>/dev/null || curl -fsSLk -o "$2" "$1" 2>/dev/null || wget -q -O "$2" "$1"
}

echo "Updating the Gazette..."
FAILED=0
for f in $FILES; do
  if get "$BASE/$f" "$APPDIR/$f.new" && [ -s "$APPDIR/$f.new" ]; then
    mv "$APPDIR/$f.new" "$APPDIR/$f"
  else
    rm -f "$APPDIR/$f.new"
    FAILED=1
    echo "Couldn't download $f"
  fi
done

if [ "$FAILED" = "0" ]; then
  echo "Done. Open Mesquito and tap Sofi's Gazette."
else
  echo "Some files didn't download. Check the wifi and try again."
fi
