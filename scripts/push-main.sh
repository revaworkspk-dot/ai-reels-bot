#!/usr/bin/env bash
# Push the commit(s) already made on HEAD to main, with retries (audit 21 Dec).
# Usage: scripts/push-main.sh "<commit message>" "<command that makes the change again>" <path>...
# A rebase that fails (another job changed the same lines, e.g. two articles adding their link words to profile.json
# at once) is aborted; the change is then made again on the newest main by the command, and committed again.
# Exits 1 when the change never reached main, so the job stops before announcing anything as live.
set -uo pipefail
msg="$1"; redo="$2"; shift 2
for i in 1 2 3 4 5 6; do
  if git fetch -q origin main; then
    if git rebase -q origin/main; then
      git push -q origin HEAD:main && exit 0
    else
      git rebase --abort 2>/dev/null || true
      echo "rebase failed (main changed the same lines) - making the change again on the newest main"
      git reset -q --hard origin/main
      bash -c "$redo" || { echo "::error::could not make the change again on the newest main"; exit 1; }
      git add -- "$@"
      git commit -qm "$msg" || { echo "the newest main already has this change"; exit 0; }
    fi
  fi
  sleep $((i * 5))
done
echo "::error::could not push to main after 6 tries - the change is NOT on main"
exit 1
