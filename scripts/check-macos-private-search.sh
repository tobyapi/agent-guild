#!/bin/sh
# Requires a signed-in macOS desktop. Synthetic input, no Google key or network required.
set -eu
cd "$(dirname "$0")/.."
test "$(uname -s)" = Darwin
temp_dir=$(mktemp -d "${TMPDIR:-/tmp}/guild-search.XXXXXXXX")
trap 'rm -rf "$temp_dir"' EXIT
clang -fobjc-arc -mmacosx-version-min=11.0 src-tauri/native/tests/private_search_panel.m \
  -framework Cocoa -framework WebKit -o "$temp_dir/private-search-panel"
"$temp_dir/private-search-panel" src-tauri/src/interface/commands/private_search/labels-ja.json
