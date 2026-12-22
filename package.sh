#!/bin/bash
# Package the universal app produced by ./build.sh [output-directory].
set -euo pipefail
cd "$(dirname "$0")"
out="${1:-$PWD/build}"
if [[ ! -d "$out/BranchTrace.app" ]]; then
  echo "Build the app with ./build.sh before packaging." >&2
  exit 1
fi
out="$(cd "$out" && pwd -P)"
app="$out/BranchTrace.app"
plist=/usr/libexec/PlistBuddy
version="$("$plist" -c 'Print :CFBundleShortVersionString' Resources/Info.plist)"
if [[ "$("$plist" -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")" != "$version" ||
      "$("$plist" -c 'Print :CFBundleIdentifier' "$app/Contents/Info.plist")" != 'io.github.yangyanlei-jiang.BranchTrace' ]]; then
  echo "Unexpected bundle or version. Rebuild BranchTrace first." >&2
  exit 1
fi

verify_app() {
  codesign --verify --deep --strict "$1"
  xcrun lipo "$1/Contents/MacOS/BranchTrace" -verify_arch arm64 x86_64
  xcrun lipo "$1/Contents/MacOS/BranchTraceGit" -verify_arch arm64 x86_64
  cmp LICENSE "$1/Contents/Resources/LICENSE"
  diff -qr -x .DS_Store Web "$1/Contents/Resources/Web"
}
verify_app "$app"

scratch="$(mktemp -d "${TMPDIR:-/tmp}/branchtrace.XXXXXX")"
mounted=0
cleanup_package() {
  if [[ "$mounted" == 1 ]]; then
    hdiutil detach "$scratch/mount" || return 1
  fi
  rm -rf "$scratch"
}
trap cleanup_package EXIT

# Generate a Finder icon view without scripting or reconfiguring Finder.
python="${PYTHON:-}"
if [[ -z "$python" ]]; then
  for candidate in python3 python3.13 python3.12 python3.11 python3.14; do
    if "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 11))' 2>/dev/null; then
      python="$candidate"
      break
    fi
  done
fi
if [[ -z "$python" ]]; then
  echo "Packaging requires Python 3.11+ with pip. Set PYTHON to its path." >&2
  exit 1
fi
"$python" -m pip --isolated --disable-pip-version-check install --no-cache-dir \
  --only-binary=:all: --require-hashes --target "$scratch/python" -r Tools/installer-requirements.txt
export PYTHONPATH="$scratch/python"
mkdir -p "$scratch/mount"
xcrun swift -module-cache-path "${CLANG_MODULE_CACHE_PATH:-$scratch/cache}" Tools/InstallerBackground.swift "$scratch"
dmg=BranchTrace-Install-macOS.dmg
zip=BranchTrace-macOS.zip
"$python" -m dmgbuild -s Tools/Installer.py -D "app=$app" \
  -D "background=$scratch/Install.png" "Install BranchTrace" "$scratch/$dmg"
hdiutil verify "$scratch/$dmg"
hdiutil attach -readonly -noautoopen -mountpoint "$scratch/mount" "$scratch/$dmg"
mounted=1
[[ "$(readlink "$scratch/mount/Applications")" == /Applications ]]
[[ -s "$scratch/mount/.background.tiff" ]]
"$python" - "$scratch/mount/.DS_Store" <<'PY'
import sys
from ds_store import DSStore
with DSStore.open(sys.argv[1], 'r') as layout:
    left = layout["BranchTrace.app"]["Iloc"]
    right = layout["Applications"]["Iloc"]
    view = layout["."]["icvp"]
    if (left != (156, 170) or right != (504, 170) or view["backgroundType"] != 2
            or not view["backgroundImageAlias"] or view["arrangeBy"] != "none"):
        sys.exit("Unexpected Finder installation layout")
    print("Finder layout verified:", left, "→", right)
PY
verify_app "$scratch/mount/BranchTrace.app"
diff -qr "$app" "$scratch/mount/BranchTrace.app"
hdiutil detach "$scratch/mount"
mounted=0

ditto -c -k --keepParent --norsrc --noextattr "$app" "$scratch/$zip"
ditto -x -k "$scratch/$zip" "$scratch/extracted"
verify_app "$scratch/extracted/BranchTrace.app"
(
  cd "$scratch"
  shasum -a 256 "$dmg" > "$dmg.sha256"
  cp "$dmg.sha256" SHA256SUMS
  shasum -a 256 "$zip" >> SHA256SUMS
  shasum -a 256 -c SHA256SUMS
  mv "$dmg" "$dmg.sha256" "$zip" SHA256SUMS "$out/"
)
printf 'Packaged BranchTrace %s in %s\n' "$version" "$out"
