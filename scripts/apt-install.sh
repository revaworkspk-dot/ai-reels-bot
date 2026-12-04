#!/usr/bin/env bash
# apt-get install that cannot hang a run: each try is capped at 4 minutes, then retried (a stuck mirror or dpkg lock
# once cost a make-reel run 47 minutes before the render started). Usage: scripts/apt-install.sh ffmpeg [more packages]
set -u
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
for try in 1 2 3; do
  if timeout 240 sudo -E apt-get install -y -qq -o DPkg::Lock::Timeout=60 -o Acquire::Retries=3 "$@" >/dev/null; then
    exit 0
  fi
  echo "apt-get install $* - try $try failed or took over 4 min; refreshing the package list and trying again"
  timeout 180 sudo -E apt-get update -qq -o Acquire::Retries=3 >/dev/null || true
done
echo "::error::could not install $* after 3 tries"
exit 1
