#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="${1:-$PWD/build}"
mkdir -p "$out"
scratch="$(mktemp -d "$out/.branchtrace.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
bundle="$scratch/BranchTrace.app"
mkdir -p "$bundle/Contents/"{MacOS,Resources/Web/plugins}
cp Resources/Info.plist "$bundle/Contents/"
cp Resources/AppIcon.icns LICENSE "$bundle/Contents/Resources/"
cp Web/*.html Web/*.css Web/*.js "$bundle/Contents/Resources/Web/"
cp Web/plugins/*.js "$bundle/Contents/Resources/Web/plugins/"
for arch in arm64 x86_64; do
  goarch="$arch"
  if [[ "$arch" == x86_64 ]]; then goarch=amd64; fi
  MACOSX_DEPLOYMENT_TARGET=13.0 CGO_ENABLED=1 GOOS=darwin GOARCH="$goarch" go -C Workbench build -trimpath -ldflags="-s -w" -o "$(cd "$scratch" && pwd)/git-$arch" .
  xcrun swiftc -module-cache-path "${CLANG_MODULE_CACHE_PATH:-$scratch/cache}/$arch" -swift-version 5 -O -target "$arch-apple-macosx13.0" Sources/*.swift -o "$scratch/$arch"
done
xcrun lipo -create "$scratch/arm64" "$scratch/x86_64" -output "$bundle/Contents/MacOS/BranchTrace"
xcrun lipo -create "$scratch/git-arm64" "$scratch/git-x86_64" -output "$bundle/Contents/MacOS/BranchTraceGit"
codesign --force --sign - --timestamp=none "$bundle/Contents/MacOS/BranchTraceGit"
codesign --force --sign - --timestamp=none "$bundle"
codesign --verify --strict "$bundle"
if [[ -e "$out/BranchTrace.app" ]]; then
  [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$out/BranchTrace.app/Contents/Info.plist")" == 'io.github.yangyanlei-jiang.BranchTrace' ]] || exit 1
  mv "$out/BranchTrace.app" "$scratch/previous.app"
fi
mv "$bundle" "$out/BranchTrace.app"
printf 'Built %s/BranchTrace.app\n' "$out"
