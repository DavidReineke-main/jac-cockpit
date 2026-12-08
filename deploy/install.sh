#!/bin/bash
# One-time setup on a Debian/Ubuntu server, as root. Safe to run again.
#   REPO=https://github.com/DavidReineke-main/cefo-hub.git DOMAIN=cefo.212-132-114-220.sslip.io bash install.sh
# A private repo needs read access for the server: install.sh makes a deploy key and prints it (GitHub › repo ›
# Settings › Deploy keys › Add, read-only), then run it again.
set -euo pipefail
REPO=${REPO:-git@github.com:DavidReineke-main/cefo-hub.git}
DOMAIN=${DOMAIN:-cefo.212-132-114-220.sslip.io}

apt-get update -qq && apt-get install -y -qq python3-venv git curl debian-keyring debian-archive-keyring apt-transport-https >/dev/null
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi
id cefo >/dev/null 2>&1 || useradd --system --home /opt/cefo-hub --shell /usr/sbin/nologin cefo

if [[ $REPO == git@* ]]; then
  [ -f /root/.ssh/cefo_deploy ] || ssh-keygen -q -t ed25519 -N "" -C "cefo-hub deploy $(hostname)" -f /root/.ssh/cefo_deploy
  grep -q cefo_deploy /root/.ssh/config 2>/dev/null || printf 'Host github.com\n  IdentityFile /root/.ssh/cefo_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
  ssh-keyscan -q github.com >> /root/.ssh/known_hosts 2>/dev/null
  if ! git ls-remote "$REPO" >/dev/null 2>&1; then
    echo; echo "Add this read-only deploy key to the repo (Settings > Deploy keys), then run install.sh again:"; echo
    cat /root/.ssh/cefo_deploy.pub; exit 1
  fi
fi
[ -d /opt/cefo-hub/.git ] || git clone -q "$REPO" /opt/cefo-hub
cd /opt/cefo-hub && git pull -q --ff-only || true
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r server/requirements.txt
mkdir -p /var/lib/cefo-hub && chown cefo /var/lib/cefo-hub

if [ ! -f /etc/cefo-hub.env ]; then
  sed "s|^SESSION_SECRET=.*|SESSION_SECRET=$(python3 -c 'import secrets;print(secrets.token_urlsafe(48))')|" deploy/cefo-hub.env.example > /etc/cefo-hub.env
  # the cockpit's Google client, if it runs on this server
  cid=$(grep -h '^GOOGLE_CLIENT_ID=' /etc/jac-cockpit.env 2>/dev/null | head -1 || true)
  [ -n "$cid" ] && sed -i "s|^GOOGLE_CLIENT_ID=.*|$cid|" /etc/cefo-hub.env
  chmod 600 /etc/cefo-hub.env
  echo "Wrote /etc/cefo-hub.env: set ADMIN_EMAILS (and GOOGLE_CLIENT_ID if empty), then: systemctl restart cefo-hub"
fi

cp deploy/cefo-hub.service deploy/cefo-hub-update.service deploy/cefo-hub-update.timer /etc/systemd/system/
chmod +x deploy/update.sh
systemctl daemon-reload
systemctl enable --now cefo-hub cefo-hub-update.timer
systemctl restart cefo-hub

if ! grep -q "^$DOMAIN" /etc/caddy/Caddyfile 2>/dev/null; then
  printf '\n%s {\n\tencode gzip\n\treverse_proxy 127.0.0.1:8090\n}\n' "$DOMAIN" >> /etc/caddy/Caddyfile
fi
systemctl reload caddy || systemctl restart caddy
sleep 2
curl -fsS -o /dev/null -w "local: %{http_code}\n" http://127.0.0.1:8090/api/config
echo "Done: https://$DOMAIN"
