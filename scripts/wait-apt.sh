#!/usr/bin/env bash
# Wait (up to 5 min) until no apt/dpkg process holds the package lock. The runner's own apt jobs, or an apt-get that
# a timeout left running, made `playwright install --with-deps` fail at once with "Could not get lock
# /var/lib/dpkg/lock-frontend" (11 Dec, runs 48829640253 twice). Never fails the run: it only waits.
for i in $(seq 1 60); do
  if ! sudo fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock >/dev/null 2>&1; then
    exit 0
  fi
  [ "$i" = 1 ] && echo "apt is busy ($(pgrep -a 'apt|dpkg' | head -3 | tr '\n' ' ')) - waiting for it to finish"
  sleep 5
done
echo "::warning::apt still busy after 5 min - continuing"
