#!/usr/bin/env bash
# Copies the Homebrew libimobiledevice tools into resources/bin and bundles their libraries
# next to them. Core tools must exist; optional tools are skipped with a warning.
set -u

PREFIX="${PREFIX:-$(brew --prefix)}"
DEST="${DEST:-resources/bin}"
mkdir -p "$DEST/libs"

copy_tool() {
  local tool="$1"
  [ -f "$PREFIX/bin/$tool" ] || return 1
  cp -f "$PREFIX/bin/$tool" "$DEST/$tool"
  chmod +x "$DEST/$tool"
  dylibbundler -of -b -x "$DEST/$tool" -d "$DEST/libs" -p @executable_path/libs >/dev/null 2>&1 \
    || echo "::warning::Could not bundle libraries for $tool"
  echo "copied $tool"
}

missing_core=0
for tool in idevice_id ideviceinfo irecovery idevicerestore; do
  copy_tool "$tool" || { echo "::error::Required tool not found: $tool"; missing_core=1; }
done
for tool in ideviceenterrecovery idevicebackup2 idevicediagnostics idevicecrashreport; do
  copy_tool "$tool" || echo "::warning::Optional tool not found, skipping: $tool"
done

echo "Files in $DEST: $(ls -1 "$DEST" | wc -l)"
[ "$missing_core" -eq 0 ] || exit 1
