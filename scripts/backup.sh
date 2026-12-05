#!/bin/bash
TIDEPOOL_ROOT="${TIDEPOOL_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
set -euo pipefail
ROOT=$TIDEPOOL_ROOT
DEST=$HOME/backups/tidepool
umask 077
mkdir -p "$DEST"
chmod 700 "$DEST"

files=()
for rel in \
  .env \
  config/tidepool.json \
  data/memory.json \
  data/stickers.json \
  data/interests.json \
  data/proposals.jsonl \
  data/curiosity-state.json \
  data/reminders.json \
  data/consolidation-state.json \
  data/dev-inbox.jsonl \
  data/audit.jsonl
do
  [ -e "$ROOT/$rel" ] && files+=("$rel")
done

stamp=$(date +%Y%m%d-%H%M%S)
archive="$DEST/tidepool-$stamp.tar.gz"
tar -czf "$archive" -C "$ROOT" "${files[@]}"
chmod 600 "$archive"
tar -tzf "$archive" >/dev/null
echo "backup: $archive ($(stat -c%s "$archive") bytes)"
find "$DEST" -maxdepth 1 -name 'tidepool-*.tar.gz' -mtime +7 -delete
