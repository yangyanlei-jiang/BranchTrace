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

mkdir -p "$scratch/image" "$scratch/mount"
ditto --norsrc --noextattr "$app" "$scratch/image/BranchTrace.app"
ln -s /Applications "$scratch/image/Applications"
dmg=BranchTrace-macOS.dmg
zip=BranchTrace-macOS.zip
hdiutil create -volname "BranchTrace $version" -fs HFS+ -format UDZO \
  -srcfolder "$scratch/image" "$scratch/$dmg"
hdiutil verify "$scratch/$dmg"
hdiutil attach -readonly -noautoopen -mountpoint "$scratch/mount" "$scratch/$dmg"
mounted=1
[[ "$(readlink "$scratch/mount/Applications")" == /Applications ]]
verify_app "$scratch/mount/BranchTrace.app"
hdiutil detach "$scratch/mount"
mounted=0

ditto -c -k --keepParent --norsrc --noextattr "$app" "$scratch/$zip"
ditto -x -k "$scratch/$zip" "$scratch/extracted"
verify_app "$scratch/extracted/BranchTrace.app"
(
  cd "$scratch"
  shasum -a 256 "$dmg" "$zip" > SHA256SUMS
  shasum -a 256 -c SHA256SUMS
  mv "$dmg" "$zip" SHA256SUMS "$out/"
)
printf 'Packaged BranchTrace %s in %s\n' "$version" "$out"
