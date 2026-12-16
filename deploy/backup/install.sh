#!/bin/bash
# Installs (or updates) the full-backup worker on the host. Run as root from
# the folder this file was copied to. r2.env and recipient.txt are set up once,
# by hand, and never leave the server (r2.env) / never hold a private key.
set -euo pipefail
cd "$(dirname "$0")"
command -v rclone >/dev/null && command -v age >/dev/null && command -v zstd >/dev/null \
  || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq rclone age zstd
install -d -m 700 /opt/etsawaa-backup
install -m 700 worker.sh /opt/etsawaa-backup/worker.sh
[ -s /opt/etsawaa-backup/r2.env ] || { echo "missing /opt/etsawaa-backup/r2.env"; exit 1; }
[ -s /opt/etsawaa-backup/recipient.txt ] || { echo "missing /opt/etsawaa-backup/recipient.txt"; exit 1; }
cat > /etc/systemd/system/etsawaa-backup.service <<'EOF'
[Unit]
Description=Etsawaa full backup worker (runs only when an admin asked)
After=docker.service

[Service]
Type=oneshot
ExecStart=/opt/etsawaa-backup/worker.sh
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=3h
StandardOutput=append:/var/log/etsawaa-backup.log
StandardError=append:/var/log/etsawaa-backup.log
EOF
cat > /etc/systemd/system/etsawaa-backup.timer <<'EOF'
[Unit]
Description=Check for requested Etsawaa backups

[Timer]
OnBootSec=1min
OnUnitInactiveSec=20s
AccuracySec=5s

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now etsawaa-backup.timer
systemctl list-timers etsawaa-backup.timer --no-pager | head -3
