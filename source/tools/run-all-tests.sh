#!/bin/bash
# Full local regression on the server at 127.0.0.1:50900 (both widths). Prints one line per suite.
cd "$(dirname "$0")/.."
O=${1:-http://127.0.0.1:50900}
for w in 1366 390; do
  for t in test-work test-units test-zoom test-qa-fixes test-visible test-framing; do
    r=$(timeout 700 node tools/$t.mjs $O --width $w 2>&1 | grep -E "^[0-9]+/[0-9]+ passed|FAIL|TEST ERROR" | tr '\n' ' ')
    echo "$t @$w: $r"
  done
done
