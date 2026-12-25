#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

app=build/Backlog.app
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
ln -sfn "$(node -p 'process.execPath')" build/node
swiftc -parse-as-library -O -target "$(uname -m)-apple-macosx13.0" Backlog.swift -o "$contents/MacOS/Backlog"
cp Info.plist "$contents/Info.plist"

icon=../public/icon-1024.png
if [[ -f "$icon" ]]; then
    iconset=build/Backlog.iconset
    mkdir -p "$iconset"
    for size in 16 32 128 256 512; do
        sips -Z "$size" "$icon" --out "$iconset/icon_${size}x${size}.png" >/dev/null
        sips -Z "$((size * 2))" "$icon" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
    done
    iconutil -c icns "$iconset" -o "$contents/Resources/Backlog.icns"
fi

codesign --force --sign - --options runtime "$app"
codesign --verify --strict "$app"
