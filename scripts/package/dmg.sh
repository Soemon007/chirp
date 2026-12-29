#!/bin/bash
# Signs release/Chirp-darwin-arm64/Chirp.app for this computer only and puts it in release/Chirp-Mac.dmg.
# It has no Developer ID, so macOS asks the person to confirm it the first time.
set -euo pipefail
cd "$(dirname "$0")/../.."
app=release/Chirp-darwin-arm64/Chirp.app
# "Hey Chirp". macOS wants to know why a program listens, and reads that from inside it.
cat > release/hey-chirp.plist <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.chirp.app.hey</string>
<key>CFBundleName</key><string>Chirp</string>
<key>NSMicrophoneUsageDescription</key><string>Chirp listens for “Hey Chirp” while you have that turned on.</string>
<key>NSSpeechRecognitionUsageDescription</key><string>Chirp listens for “Hey Chirp”. Your speech stays on this Mac.</string>
</dict></plist>
PLIST
swiftc -O -swift-version 5 -target arm64-apple-macos13.0 scripts/package/hey-chirp.swift -o "$app/Contents/Resources/hey-chirp" \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker release/hey-chirp.plist
codesign --force --sign - --identifier dev.chirp.app.hey "$app/Contents/Resources/hey-chirp"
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
