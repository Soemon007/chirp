#!/bin/bash
# Signs release/Chirp-darwin-arm64/Chirp.app for this computer only and puts it in release/Chirp-Mac.dmg.
# It has no Developer ID, so macOS asks the person to confirm it the first time.
set -euo pipefail
cd "$(dirname "$0")/.."
app=release/Chirp-darwin-arm64/Chirp.app
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
rm -rf release/dmg release/Chirp-Mac.dmg
mkdir release/dmg
cp -R "$app" release/dmg/
ln -s /Applications release/dmg/Applications
for try in 1 2 3; do # hdiutil is now and then busy
  hdiutil create -volname Chirp -srcfolder release/dmg -format UDZO -ov release/Chirp-Mac.dmg && break
  [ $try = 3 ] && exit 1
  sleep 5
done
rm -rf release/dmg
