#!/bin/sh
# Pulls main; restarts the service only when something changed. Run by cefo-hub-update.timer as root.
set -e
cd /opt/cefo-hub
old=$(git rev-parse HEAD)
git fetch -q origin main
git reset -q --hard origin/main
new=$(git rev-parse HEAD)
[ "$old" = "$new" ] && exit 0
.venv/bin/pip install -q -r server/requirements.txt
chown -R cefo /opt/cefo-hub/data 2>/dev/null || true
systemctl restart cefo-hub
echo "updated $old -> $new"
