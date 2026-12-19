#!/bin/bash
# Full backup worker for etsawaa.com: runs on the HOST as root, started every
# 20 seconds by etsawaa-backup.timer. Does nothing unless an admin asked for a
# backup on /admin/backups (public.backup_jobs, status 'queued').
#
# What it saves, encrypted with the owner's public key (recipient.txt; the
# private restore key is NOT on this server):
#   - the 3 databases (site, staff portal, fakarli) + their roles
#   - /opt (all apps, configs, .env files, storage files, mail), minus the raw
#     database folders (dumped above) and rebuildable caches
#   - /etc (system config), root's crontab, docker volumes
# and uploads it to Cloudflare R2 with a write token that only works from this
# server's IPv4 and IPv6 addresses and only on the etsawaa-backups bucket.
set -uo pipefail
umask 077

DIR=/opt/etsawaa-backup
exec 9>/run/etsawaa-backup.lock
flock -n 9 || exit 0

sql() { docker exec -i supabase-db psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 -tA "$@"; }

ID=$(echo "select public.fn_backup_claim();" | sql) || exit 1
ID=$(echo "$ID" | tr -d '[:space:]')
[ -z "$ID" ] && exit 0
[[ "$ID" =~ ^[0-9a-f-]{36}$ ]] || exit 1

WORK=""
cleanup() { [ -n "$WORK" ] && rm -rf "$WORK"; }
step() { printf "update public.backup_jobs set step = '%s', progress = %d where id = '%s';\n" "$1" "$2" "$ID" | sql >/dev/null; }
fail() {
  echo "$(date -Is) backup $ID failed: $1" >&2
  printf "select public.fn_backup_finish('%s', false, null, null, null, :'msg');\n" "$ID" | sql -v msg="$1" >/dev/null
  cleanup
  exit 1
}
trap 'fail "interrupted"' INT TERM

set -a; . "$DIR/r2.env"; set +a
RECIPIENT="$DIR/recipient.txt"
[ -s "$RECIPIENT" ] || fail "no encryption key"
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
  RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
  RCLONE_CONFIG_R2_ENDPOINT="https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true

FREE_KB=$(df --output=avail /var/tmp | tail -1)
[ "$FREE_KB" -gt 10485760 ] || fail "less than 10 GB free on the server disk"

WORK=$(mktemp -d /var/tmp/etsawaa-backup.XXXXXX)
STAMP=$(date -u +%Y%m%d-%H%M%S)
NAME="etsawaa-full-$STAMP.tar.zst.age"
mkdir -p "$WORK/dumps"

# 1. databases (a consistent snapshot each, unlike copying their folders)
step databases 5
docker exec supabase-db pg_dump -U postgres -d postgres -Fc > "$WORK/dumps/site-db.dump" || fail "site database dump failed"
docker exec supabase-db pg_dumpall -U postgres --roles-only > "$WORK/dumps/site-roles.sql" || fail "site roles dump failed"
step databases 15
docker exec ops-db pg_dump -U supabase_admin -d postgres -Fc > "$WORK/dumps/hug-db.dump" || fail "staff portal database dump failed"
docker exec ops-db pg_dumpall -U supabase_admin --roles-only > "$WORK/dumps/hug-roles.sql" || fail "staff portal roles dump failed"
step databases 22
docker exec db2-db pg_dump -U supabase_admin -d postgres -Fc > "$WORK/dumps/fakarli-db.dump" || fail "fakarli database dump failed"
docker exec db2-db pg_dumpall -U supabase_admin --roles-only > "$WORK/dumps/fakarli-roles.sql" || fail "fakarli roles dump failed"
crontab -l > "$WORK/dumps/root-crontab.txt" 2>/dev/null || true
docker ps -a --format '{{.Names}}\t{{.Image}}\t{{.Status}}' > "$WORK/dumps/containers.txt" 2>/dev/null || true
cat > "$WORK/dumps/README.txt" <<EOF
Etsawaa full backup $STAMP (UTC)
Restore: age -d -i etsawaa-backup-RESTORE-KEY.txt $NAME | zstd -d | tar -x
dumps/*.dump  -> pg_restore (site: supabase-db as postgres; hug: ops-db, fakarli: db2-db as supabase_admin)
opt/ etc/ var/lib/docker/volumes/ -> files as they were on the server
EOF

# 2. files + encryption, streamed: nothing unencrypted is written except the dumps above
step files 30
tar -C / -cf - \
  --exclude='opt/supabase/volumes/db/data' --exclude='opt/supabase-ops/volumes/db/data' \
  --exclude='opt/supabase-db2/volumes/db/data' --exclude='opt/containerd' \
  --exclude='*/node_modules' --exclude='var/lib/docker/volumes/*clamav*' \
  --warning=no-file-changed --warning=no-file-removed --ignore-failed-read \
  opt etc var/lib/docker/volumes \
  -C "$WORK" dumps \
  | zstd -q -T0 -9 | age -R "$RECIPIENT" > "$WORK/$NAME"
RC=("${PIPESTATUS[@]}")
# tar exit 1 = some file changed while it was read (logs): still a good backup
[ "${RC[0]}" -le 1 ] && [ "${RC[1]}" -eq 0 ] && [ "${RC[2]}" -eq 0 ] || fail "archive or encryption failed (${RC[*]})"
rm -rf "$WORK/dumps"

SIZE=$(stat -c %s "$WORK/$NAME")
SHA=$(sha256sum "$WORK/$NAME" | cut -d' ' -f1)
KEY="full/$NAME"

# 3. upload
step upload 70
rclone copyto "$WORK/$NAME" "r2:$R2_BUCKET/$KEY" --retries 5 --low-level-retries 20 \
  --s3-chunk-size 64M --s3-upload-concurrency 4 --log-level ERROR || fail "upload to R2 failed"
step verify 95
REMOTE=$(rclone size "r2:$R2_BUCKET/$KEY" --json 2>/dev/null | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')
[ "$REMOTE" = "$SIZE" ] || fail "uploaded size does not match"

printf "select public.fn_backup_finish('%s', true, %d, :'key', :'sha', null);\n" "$ID" "$SIZE" \
  | sql -v key="$KEY" -v sha="$SHA" >/dev/null || fail "could not record the result"
# The Hug staff portal shows when the last full backup finished (its settings page). Best effort only.
printf "insert into public.system_settings(key,value,updated_at) values('last_full_backup', jsonb_build_object('finished_at', now(), 'size_bytes', %d), now()) on conflict (key) do update set value=excluded.value, updated_at=now();\n" "$SIZE" \
  | docker exec -i ops-db psql -X -q -U supabase_admin -d postgres >/dev/null 2>&1 || true
echo "$(date -Is) backup $ID ok: $KEY $SIZE bytes"
cleanup
