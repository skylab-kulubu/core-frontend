#!/usr/bin/env bash
# The browser specs in parts, several at a time on one Linux machine: scripts/e2e-parts.sh <spec>…
#
# The build holds the stand-ins' addresses, so on one network two specs cannot run side by side: both
# would listen on the same port. Each lane here has a network of its own (ip netns), with its own panel
# server from the one build and its own stand-ins on those ports. Nothing in it reaches the internet or
# another lane. A lane takes the next part (playwright --shard) until none is left.
#
# E2E_LANES and E2E_PARTS set how many. Every part's report is in blob-report/.
set -euo pipefail

specs=("$@")
# Playwright takes the names as filters and says nothing of one that matches no file
for spec in "${specs[@]}"; do
  [[ -f $spec ]] || { echo "::error::No such spec: $spec"; exit 1; }
done
# One core is left over: with a lane on each, a page under load now and then missed a 5 s expectation
lanes=${E2E_LANES:-$(($(nproc) - 1))}
parts=${E2E_PARTS:-$((lanes * 4))}
work=$(mktemp -d)
mkdir -p blob-report test-results

# Runs a command in a lane's network, as this user and with this environment
in_lane() {
  local lane=$1
  shift
  sudo -E env "PATH=$PATH" ip netns exec "e2e-$lane" \
    setpriv --reuid="$(id -u)" --regid="$(id -g)" --init-groups "$@"
}

lane() {
  local lane=$1 part log failed=0
  sudo ip netns add "e2e-$lane"
  sudo ip -n "e2e-$lane" link set lo up
  # An interface beside loopback, leading nowhere: without one the browser says it is offline
  sudo ip -n "e2e-$lane" link add nowhere type dummy
  sudo ip -n "e2e-$lane" address add 192.0.2.1/32 dev nowhere
  sudo ip -n "e2e-$lane" link set nowhere up

  in_lane "$lane" node_modules/.bin/next start -p 3100 > "next-$lane.log" 2>&1 &
  if ! in_lane "$lane" curl -s -o /dev/null --retry 60 --retry-delay 1 --retry-connrefused http://localhost:3100/login; then
    echo "::error::The panel did not start in lane $lane"
    cat "next-$lane.log"
    return 1
  fi

  for part in $(seq "$parts"); do
    # Making the directory claims the part: one lane alone can
    mkdir "$work/$part" 2> /dev/null || continue
    log=$work/$part/log
    if PLAYWRIGHT_BLOB_OUTPUT_FILE=blob-report/part-$part.zip in_lane "$lane" \
      node_modules/.bin/playwright test "${specs[@]}" --project=chromium --workers=1 \
      --shard="$part/$parts" --reporter=list,blob --output="test-results/part-$part" > "$log" 2>&1; then
      sed -i "1i ::group::Part $part/$parts, lane $lane" "$log"
      echo '::endgroup::' >> "$log"
    else
      failed=1
      sed -i "1i ::error::Part $part/$parts failed" "$log"
    fi
    touch "$work/$part/ran"
    cat "$log"
  done
  return "$failed"
}

pids=()
# The servers end with the machine's lanes, however this script ends
trap 'for number in $(seq "$lanes"); do sudo ip netns pids "e2e-$number" 2> /dev/null | xargs -r sudo kill || true; sudo ip netns delete "e2e-$number" 2> /dev/null || true; done' EXIT
for number in $(seq "$lanes"); do
  lane "$number" &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
for part in $(seq "$parts"); do
  [[ -e $work/$part/ran ]] || { echo "::error::Part $part/$parts did not run"; status=1; }
done
exit "$status"
