#!/bin/bash
# Deploy etsawaa.com: build locally for production, upload ONLY build/ (+ package
# files and PDF fonts), then the VPS rebuilds the runtime image and restarts.
# usage (Git Bash):  bash deploy/deploy.sh
set -e
cd "$(dirname "$0")/.."
KEY=~/.ssh/etsawa_vps
HOST=root@77.216.145.160
# a failed build must never be uploaded: stop here unless it finished completely
LOG="$(mktemp)"
rm -rf build
if ! SITE_URL=https://etsawaa.com npm run build >"$LOG" 2>&1 || [ ! -f build/server/index.js ] || [ ! -d build/client/assets ]; then
  tail -20 "$LOG"
  echo "build failed: nothing was uploaded"
  exit 1
fi
grep -E "built in|fix-build-paths" "$LOG" || true
rm -f "$LOG"
TMP="$(mktemp -d)"
tar -czf "$TMP/etsawaa-build.tgz" build public/fonts package.json package-lock.json
scp -q -i $KEY "$TMP/etsawaa-build.tgz" deploy/Dockerfile deploy/docker-compose.yml deploy/remote-deploy.sh deploy/clamd.conf $HOST:/opt/etsawaa/
rm -rf "$TMP"
ssh -i $KEY $HOST 'bash /opt/etsawaa/remote-deploy.sh'
echo "Note: your local build/ now targets https://etsawaa.com — run 'npm run build' again before using npm start locally."
