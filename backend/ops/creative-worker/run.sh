#!/bin/sh
set -eu
test "${CREATIVE_WORKER_ENABLED:-}" = true
test "${CLOUD_STORAGE_ENABLED:-}" = true
ffmpeg -version >/dev/null
ffprobe -version >/dev/null
umask 077
db=/var/lib/creative-signatures
config="$(mktemp)"
sample="$(mktemp)"
trap 'rm -f "$config" "$sample"' EXIT
printf 'DatabaseDirectory %s\nDatabaseMirror database.clamav.net\n' "$db" > "$config"
printf 'BlinkMyAd scanner readiness check\n' > "$sample"
export CREATIVE_CLAM_DATABASE="$db"
refresh_at=0
while true; do
  now="$(date +%s)"
  if [ "$now" -ge "$refresh_at" ]; then
    # If signature refresh or scanner health fails, do not claim any uploads.
    if ! timeout 240s freshclam --config-file="$config" --stdout ||
       ! timeout 60s clamscan --database="$db" --no-summary "$sample"; then
      echo 'Creative scanner is not ready; leaving queued uploads untouched.' >&2
      sleep 900
      continue
    fi
    refresh_at=$((now + 14400))
  fi
  if ! npm run --silent creative:worker; then
    echo 'Creative worker iteration failed.' >&2
    sleep 60
    continue
  fi
  sleep 20
done
