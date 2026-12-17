#!/usr/bin/env bash
# Sideload the bench channel and capture its console output.
# Uses ROKU_DEV_TARGET / ROKU_DEVPASSWORD from the environment.
set -euo pipefail

IP="${ROKU_DEV_TARGET:?set ROKU_DEV_TARGET}"
PW="${ROKU_DEVPASSWORD:?set ROKU_DEVPASSWORD}"
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-$DIR/out}"
mkdir -p "$OUT"

cd "$DIR"
rm -f "$OUT/hsbench.zip"
zip -q -r "$OUT/hsbench.zip" manifest source components

# home first (kills current app), then install
curl -s -d '' "http://$IP:8060/keypress/Home" > /dev/null
sleep 2
INSTALL_RESP="$(curl -s --user "rokudev:$PW" --digest \
  -F "mysubmit=Install" -F "archive=@$OUT/hsbench.zip" \
  "http://$IP/plugin_install")"
INSTALL_RESULT="$(printf '%s' "$INSTALL_RESP" | grep -o "Identical to previous version\|Install Success\|Install Failure[^<]*" | head -1)"
echo "install: ${INSTALL_RESULT:-<no recognizable status>}"
# Abort rather than launching whatever channel was previously installed — a stale
# channel would produce misleading benchmark output (RESULTS.md derives from this).
case "$INSTALL_RESULT" in
  "Install Success"|"Identical to previous version") ;;
  *) echo "ERROR: sideload did not succeed; aborting before launch." >&2; exit 1 ;;
esac

curl -s -d '' "http://$IP:8060/launch/dev" > /dev/null

# Port 8085 is single-client: a long-running `hst debugger:start` (or any other
# telnet client) on this machine will repeatedly boot our capture mid-run. So we
# reconnect in a loop and rely on main.brs buffering all CSV lines and re-dumping
# them in bursts (DUMP_START/DUMP_END) — any surviving window catches a full copy.
# `< /dev/null` keeps a backgrounded-style nc from dying on stdin.
: > "$OUT/console.log"
END=$((SECONDS + 90))
while [ $SECONDS -lt $END ]; do
  nc -w 5 "$IP" 8085 < /dev/null >> "$OUT/console.log" 2>/dev/null || true
  grep -q "BENCH_EXIT" "$OUT/console.log" 2>/dev/null && break
done

# dedupe across reconnect replays + the repeated dumps
grep -E "^(TYPE|FLAVOR|DBLCHK|BASELINE|RESULT|EQUIV|BENCH_DONE)" "$OUT/console.log" | sort -u > "$OUT/results.csv"

echo "--- markers captured ---"
echo "RESULT lines: $(grep -c "^RESULT," "$OUT/results.csv")"
grep "^BENCH_DONE" "$OUT/results.csv" || echo "WARNING: no BENCH_DONE marker (capture missed or crash — check $OUT/console.log)"
