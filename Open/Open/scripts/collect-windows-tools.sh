#!/usr/bin/env bash
# Copies the libimobiledevice tools and every DLL they need from the MSYS2 MinGW64 prefix
# into resources/bin. Core tools must exist; optional tools are skipped with a warning.
set -u

SRC="${SRC:-/mingw64/bin}"
DEST="${DEST:-resources/bin}"
mkdir -p "$DEST"

# copy_tool <name to install as> <candidate file name without .exe>...
# MSYS2 ships idevicerestore as x86_64-w64-mingw32-idevicerestore.exe, so both names are tried.
copy_tool() {
  local want="$1"; shift
  local cand
  for cand in "$@"; do
    if [ -f "$SRC/$cand.exe" ]; then
      cp -f "$SRC/$cand.exe" "$DEST/$want.exe"
      echo "copied $cand.exe as $want.exe"
      ldd "$SRC/$cand.exe" 2>/dev/null | awk '/=> \/mingw64\//{print $3}' | sort -u | while read -r dll; do
        [ -f "$DEST/$(basename "$dll")" ] || cp "$dll" "$DEST/"
      done
      return 0
    fi
  done
  return 1
}

missing_core=0
for tool in idevice_id ideviceinfo irecovery; do
  copy_tool "$tool" "$tool" || { echo "::error::Required tool not found: $tool"; missing_core=1; }
done
copy_tool idevicerestore idevicerestore x86_64-w64-mingw32-idevicerestore \
  || { echo "::error::Required tool not found: idevicerestore"; missing_core=1; }

for tool in ideviceenterrecovery idevicebackup2 idevicediagnostics idevicecrashreport; do
  copy_tool "$tool" "$tool" || echo "::warning::Optional tool not found, skipping: $tool"
done

echo "Files in $DEST: $(ls -1 "$DEST" | wc -l)"
[ "$missing_core" -eq 0 ] || exit 1
