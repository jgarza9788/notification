#!/usr/bin/env bash
# Run: bash tests/store.test.sh
# Drives bin/notification-store against scratch directories.
set -uo pipefail

here=$(cd "$(dirname "$0")/.." && pwd)
store_bin=$here/bin/notification-store
tmp=$(mktemp -d)
trap 'kill "${watch_pid:-}" 2>/dev/null; rm -rf "$tmp"' EXIT

export NS_SRC_DIR=$tmp/src NS_STORE=$tmp/store
mkdir -p "$NS_SRC_DIR/history"

failed=0
ok() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; failed=$((failed + 1)); fi; }

now=$(($(date +%s%N) / 1000000))
old=$((now - 40 * 86400000))
printf '{"id":1,"originalId":1,"app":"Slack","appIcon":"","summary":"one","body":"b1","image":"","glyph":"","execArgv":"","urgency":1,"timestamp":%s}\n' "$((now - 2000))" > "$NS_SRC_DIR/history/$((now - 2000))-1.json"
printf '{"id":2,"originalId":2,"app":"","appIcon":"com.mitchellh.ghostty","summary":"two","body":"b2","image":"","glyph":"","execArgv":"[\\"omarchy-cmd-screenshot-edit\\",\\"/home/u/Pictures/shot one.png\\"]","urgency":2,"timestamp":%s}\n' "$((now - 1000))" > "$NS_SRC_DIR/$((now - 1000))-2.json"
printf '{"id":3,"originalId":3,"app":"Old","summary":"old","timestamp":%s}\n' "$old" > "$NS_SRC_DIR/history/$old-3.json"
echo 'not json' > "$NS_SRC_DIR/history/123-9.json"

out=$("$store_bin" sync)
ok "sync ok" '[[ $(jq -r .ok <<< "$out") == true ]]'
list=$("$store_bin" list)
ok "old entry pruned, junk skipped" '[[ $(jq length <<< "$list") == 2 ]]'
ok "newest first" '[[ $(jq -r ".[0].summary" <<< "$list") == two ]]'
ok "picture path kept from execArgv" '[[ $(jq -r ".[0].file" <<< "$list") == "/home/u/Pictures/shot one.png" ]]'
ok "command itself not kept" '[[ $(jq -r ".[0] | has(\"execArgv\")" <<< "$list") == false ]]'
ok "originalId kept" '[[ $(jq -r ".[0].originalId" <<< "$list") == 2 ]]'

# Moving a toast into history must not archive it twice.
mv "$NS_SRC_DIR/$((now - 1000))-2.json" "$NS_SRC_DIR/history/"
"$store_bin" sync >/dev/null
ok "no duplicate after move to history" '[[ $("$store_bin" list | jq length) == 2 ]]'

# Watch picks up new files.
"$store_bin" watch > "$tmp/watch.out" &
watch_pid=$!
sleep 1
printf '{"id":4,"originalId":4,"app":"Signal","summary":"four","timestamp":%s}\n' "$now" > "$NS_SRC_DIR/$now-4.json"
for _ in 1 2 3 4 5 6 7 8 9 10; do grep -q '"four"' "$tmp/watch.out" && break; sleep 0.3; done
ok "watch emits new entry" 'grep -q "\"summary\":\"four\"" "$tmp/watch.out"'
"$store_bin" seen 777 >/dev/null
for _ in 1 2 3 4 5 6 7 8 9 10; do grep -q '"changed"' "$tmp/watch.out" && break; sleep 0.3; done
ok "watch reports store changes" 'grep -q "\"changed\":true" "$tmp/watch.out"'
kill "$watch_pid" 2>/dev/null; wait "$watch_pid" 2>/dev/null
ok "watch archived it" '[[ $("$store_bin" list | jq length) == 3 ]]'

key=$("$store_bin" list | jq -r '.[0].key')
"$store_bin" remove "$key" >/dev/null
ok "remove" '[[ $("$store_bin" list | jq length) == 2 ]]'
"$store_bin" sync >/dev/null
ok "removed entry stays removed after sync" '[[ $("$store_bin" list | jq length) == 2 ]]'
ok "remove rejects junk key" '! "$store_bin" remove "../x" >/dev/null'

NS_MAX_ITEMS=1 "$store_bin" prune >/dev/null
ok "maxItems keeps newest" '[[ $("$store_bin" list | jq -r ".[0].summary") == two && $("$store_bin" list | jq length) == 1 ]]'

"$store_bin" seen 12345 >/dev/null
ok "seen round-trips" '[[ $("$store_bin" seen | jq .seen) == 12345 ]]'

"$store_bin" clear >/dev/null
ok "clear" '[[ $("$store_bin" list | jq length) == 0 ]]'
"$store_bin" sync >/dev/null
ok "clear survives sync" '[[ $("$store_bin" list | jq length) == 0 ]]'
rm -f "$NS_SRC_DIR"/history/*.json "$NS_SRC_DIR"/*.json
"$store_bin" prune >/dev/null
ok "tombstones dropped once source is gone" '[[ ! -s "$NS_STORE/removed" ]]'

"$store_bin" seed 5 >/dev/null
ok "seed" '[[ $("$store_bin" list | jq length) == 5 ]]'

# A damaged line is skipped, and pruning keeps everything around it.
sed -i '2s/.*/{"key":"broken/' "$NS_STORE/archive.jsonl"
ok "list skips a damaged line" '[[ $("$store_bin" list | jq length) == 4 ]]'
"$store_bin" prune >/dev/null
ok "prune keeps lines after a damaged one" '[[ $(wc -l < "$NS_STORE/archive.jsonl") == 4 ]]'

ok "archive is private" '[[ $(stat -c %a "$NS_STORE") == 700 ]]'

# Omarchy 4.5 keeps the rows in live.json / history.json arrays, with `ts` in
# seconds and random keys, instead of one file per toast.
export NS_SRC_DIR=$tmp/v6/src NS_STORE=$tmp/v6/store
mkdir -p "$NS_SRC_DIR"
ts_live=$(( $(date +%s) - 5 ))
ts_hist=$(( ts_live - 60 ))
printf '[{"key":"ab12cd34ef","app":"Signal","summary":"array live","body":"b","ts":%s}]\n' "$ts_live" > "$NS_SRC_DIR/live.json"
printf '[{"key":"zz98yy77xx","app":"Slack","summary":"array history","body":"b","ts":%s,"closed_ts":%s,"closed_reason":"expired"}]\n' "$ts_hist" "$ts_hist" > "$NS_SRC_DIR/history.json"
"$store_bin" sync >/dev/null
ok "array store sync" '[[ $("$store_bin" list | jq length) == 2 ]]'
ok "array store ts in seconds becomes ms" '[[ $("$store_bin" list | jq -r ".[0].timestamp") == $((ts_live * 1000)) ]]'
ok "array live keys" '[[ $("$store_bin" live | jq -r ".[0]") == ab12cd34ef ]]'
"$store_bin" sync >/dev/null
ok "array store no duplicates" '[[ $("$store_bin" list | jq length) == 2 ]]'
"$store_bin" clear >/dev/null
"$store_bin" sync >/dev/null
ok "array clear survives sync" '[[ $("$store_bin" list | jq length) == 0 ]]'

# A tombstoned key starting with a dash must not be read as a grep option (it
# used to swallow the rest of the loop), and rows after it still archive.
printf -- '--\n' >> "$NS_STORE/removed"
ts_dash=$(( ts_live + 10 ))
printf '[{"key":"--","app":"Dash","summary":"dash row","ts":%s},{"key":"afterdash_1","app":"Dash","summary":"after dash","ts":%s}]\n' \
  "$ts_dash" "$ts_dash" > "$NS_SRC_DIR/live.json"
timeout 15 "$store_bin" sync >/dev/null; sync_rc=$?
ok "sync survives a dash key" '[[ $sync_rc == 0 ]]'
ok "row after the dash key archived" '[[ $("$store_bin" list | jq -r "[.[] | select(.key == \"afterdash_1\")] | length") == 1 ]]'
ok "dash key stays removed" '[[ $("$store_bin" list | jq -r "[.[] | select(.key == \"--\")] | length") == 0 ]]'
"$store_bin" remove afterdash_1 >/dev/null
ok "remove accepts an underscore key" '[[ $("$store_bin" list | jq -r "[.[] | select(.key == \"afterdash_1\")] | length") == 0 ]]'

echo
(( failed == 0 )) && echo "all passed" || echo "$failed failed"
exit $(( failed > 0 ))
