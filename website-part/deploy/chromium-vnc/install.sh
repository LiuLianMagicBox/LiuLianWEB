#!/bin/sh
# Debian 13, systemd 257+. Run as root with the website process's host UID.
set -eu
cd "$(dirname "$0")"
uid=$(id -u "${1:?Pass the unprivileged website user or UID}")
[ "$uid" -ne 0 ] || { echo 'A non-root website user is required' >&2; exit 1; }
gid=$(id -g "$uid")
for bin in Xtigervnc openbox socat xauth python3 /usr/lib/chromium/chromium; do
    command -v "$bin" >/dev/null || { echo "Missing $bin" >&2; exit 1; }
done
root=/var/lib/liulian-vnc/root
install -d -m 0755 "$root/etc/chromium/policies/managed" "$root/tmp" "$root/usr" \
    /etc/systemd/system/liulian-vnc.socket.d
for name in bin lib lib64; do ln -sfn "usr/$name" "$root/$name"; done
install -m 0644 desktop.py openbox.xml "$root/"
install -m 0644 policy.json "$root/etc/chromium/policies/managed/desktop.json"
install -m 0644 liulian-vnc.socket liulian-vnc@.service /etc/systemd/system/
printf '[Socket]\nSocketUser=%s\n' "$uid" > /etc/systemd/system/liulian-vnc.socket.d/owner.conf
# Only the website can create proxy sockets. A desktop sees just the non-listable
# proxy directory, not the socket that launches desktops or the host's /run.
cat > /etc/tmpfiles.d/liulian-vnc.conf <<EOF
d /run/liulian-vnc 0750 root $gid -
d /run/liulian-vnc/proxy 0711 $uid root -
EOF
systemd-tmpfiles --create /etc/tmpfiles.d/liulian-vnc.conf
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/liulian-vnc.socket /etc/systemd/system/liulian-vnc@.service
systemctl enable --now liulian-vnc.socket
