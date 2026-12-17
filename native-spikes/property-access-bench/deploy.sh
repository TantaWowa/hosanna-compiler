#!/usr/bin/env bash
# Sideload the benchmark and capture its Roku debug-console markers.
set -euo pipefail

IP="${ROKU_DEV_TARGET:?set ROKU_DEV_TARGET}"
PW="${ROKU_DEVPASSWORD:?set ROKU_DEVPASSWORD}"
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-$DIR/out}"
mkdir -p "$OUT"

cd "$DIR"
rm -f "$OUT/property-access-bench.zip"
zip -q -r "$OUT/property-access-bench.zip" manifest source components

curl -s -d '' "http://$IP:8060/keypress/Home" > /dev/null
sleep 2
INSTALL_RESP="$(curl -s --user "rokudev:$PW" --digest \
  -F "mysubmit=Install" -F "archive=@$OUT/property-access-bench.zip" \
  "http://$IP/plugin_install")"
INSTALL_RESULT="$(printf '%s' "$INSTALL_RESP" | grep -o "Identical to previous version\|Install Success\|Install Failure[^<]*" | head -1)"
echo "install: ${INSTALL_RESULT:-<no recognizable status>}"
case "$INSTALL_RESULT" in
  "Install Success"|"Identical to previous version") ;;
  *) echo "ERROR: sideload did not succeed; aborting before launch." >&2; exit 1 ;;
esac

curl -s -d '' "http://$IP:8060/launch/dev" > /dev/null

: > "$OUT/console.log"
END=$((SECONDS + 180))
while [ $SECONDS -lt $END ]; do
  nc -w 5 "$IP" 8085 < /dev/null >> "$OUT/console.log" 2>/dev/null || true
  grep -q "BENCH_EXIT" "$OUT/console.log" 2>/dev/null && break
done

grep -E "^(META|READ|SAMPLE|SUMMARY|KEYS|CHECKSUM|BENCH_DONE)" "$OUT/console.log" | sort -u > "$OUT/results.csv"

echo "--- benchmark result ---"
grep -E "^(META|READ|SUMMARY|KEYS|CHECKSUM|BENCH_DONE)" "$OUT/results.csv" || true
if ! grep -q "^BENCH_DONE" "$OUT/results.csv"; then
  echo "ERROR: benchmark did not complete; inspect $OUT/console.log" >&2
  exit 1
fi
