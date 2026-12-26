#!/usr/bin/env bash
# The browser specs in parts, several at a time on one Linux machine: scripts/e2e-parts.sh <spec>…
#
# The build holds the stand-ins' addresses, so two specs cannot run side by side on one network: both
# would listen on the same port. Each lane here has a network of its own (ip netns, loopback alone),
# with its own panel server from the one build and its own stand-ins on those ports. A lane takes the
# next part (playwright --shard) until none is left; nothing in it reaches the internet or another lane.
#
# E2E_LANES and E2E_PARTS set how many. The reports of all parts are in blob-report/, one file each.
set -euo pipefail

lanes=${E2E_LANES:-$(nproc)}
parts=${E2E_PARTS:-$((lanes * 3))}
work=$(mktemp -d)
mkdir -p blob-report test-results

# Runs a command in a lane's network as this user, with this environment
in_lane() {
  local lane=$1
  shift
  sudo -E env "PATH=$PATH" ip netns exec "e2e-$lane" \
    setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups "$@"
}

lane() {
  local lane=$1 part log failed=0 server
  sudo ip netns add "e2e-$lane"
  sudo ip -n "e2e-$lane" link set lo up
  in_lane "$lane" node_modules/.bin/next start -p 3100 > "next-$lane.log" 2>&1 &
  server=$!
  if ! in_lane "$lane" curl -s -o /dev/null --retry 60 --retry-delay 1 --retry-connrefused http://localhost:3100/login; then
    cat "next-$lane.log"
    return 1
  fi
  for part in $(seq "$parts"); do
    # The directory is the claim: only one lane makes it
    mkdir "$work/$part" 2> /dev/null || continue
    log=$work/$part/log
    if PLAYWRIGHT_BLOB_OUTPUT_FILE=blob-report/part-$part.zip in_lane "$lane" node_modules/.bin/playwright test "${specs[@]}" \
      --project=chromium --workers=1 --shard="$part/$parts" --pass-with-no-tests \
      --reporter=list,blob --output="test-results/part-$part" > "$log" 2>&1; then
      { echo "::group::Part $part/$parts, lane $lane: $(grep -E '^ +[0-9]+ passed' "$log" | xargs)"; cat "$log"; echo '::endgroup::'; } > "$log.out"
    else
      failed=1
      { echo "::error::Part $part/$parts failed"; cat "$log"; } > "$log.out"
    fi
    cat "$log.out"
  done
  sudo kill "$server" 2> /dev/null || true
  return "$failed"
}

specs=("$@")
pids=()
for number in $(seq "$lanes"); do
  lane "$number" &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
# Every part ran: a lane that never started its server leaves its parts to the others
[[ $(find "$work" -mindepth 1 -maxdepth 1 -type d | wc -l) -eq $parts ]] || status=1
exit "$status"
