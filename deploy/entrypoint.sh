#!/bin/sh
# Starts the API. Archives uploaded to DATA_DIR are applied first, once (each is deleted after
# unpacking; see "Deploy" in the README):
#   restore.tar.gz        pglite/ and media/: replaces the volume's data
#   media-overlay.tar.gz  files under media/: added or overwritten, the database untouched
set -eu

unpack() {
  if tar -tzf "$1" >/dev/null 2>&1; then
    tar -xzf "$1" -C "$2"
    rm -f "$1"
  else
    echo "not applying $1: unreadable archive, renamed to $(basename "$1").invalid" >&2
    mv "$1" "$1.invalid"
    return 1
  fi
}

restore="$DATA_DIR/restore.tar.gz"
if [ -f "$restore" ]; then
  echo "restoring $restore"
  rm -rf "$DATA_DIR/pglite.previous" "$DATA_DIR/media.previous"
  [ -d "$DATA_DIR/pglite" ] && mv "$DATA_DIR/pglite" "$DATA_DIR/pglite.previous"
  [ -d "$DATA_DIR/media" ] && mv "$DATA_DIR/media" "$DATA_DIR/media.previous"
  if unpack "$restore" "$DATA_DIR"; then
    chmod 700 "$DATA_DIR/pglite"
    rm -rf "$DATA_DIR/pglite.previous" "$DATA_DIR/media.previous"
  else
    mv "$DATA_DIR/pglite.previous" "$DATA_DIR/pglite" 2>/dev/null || true
    mv "$DATA_DIR/media.previous" "$DATA_DIR/media" 2>/dev/null || true
  fi
fi

overlay="$DATA_DIR/media-overlay.tar.gz"
if [ -f "$overlay" ]; then
  echo "applying $overlay"
  mkdir -p "$DATA_DIR/media"
  unpack "$overlay" "$DATA_DIR/media" || true
fi

exec node apps/api/dist/main.js
