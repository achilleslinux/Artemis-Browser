#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

DERIVED="dist/ios-derived"
xcodebuild \
  -project ios/ArtemisBrowser.xcodeproj \
  -scheme ArtemisBrowser \
  -sdk iphoneos \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM="" \
  -derivedDataPath "$DERIVED" \
  build

APP="$DERIVED/Build/Products/Release-iphoneos/Artemis Browser.app"
STAGE="$(mktemp -d)"
mkdir -p "$STAGE/Payload"
cp -R "$APP" "$STAGE/Payload/"
mkdir -p dist
VERSION="${ARTEMIS_VERSION:-$(node -p "require('./package.json').version")}"
IPA="dist/Artemis-Browser-${VERSION}-iphoneos.ipa"
rm -f "$IPA"
(cd "$STAGE" && zip -qry "$OLDPWD/$IPA" Payload)
rm -rf "$STAGE"
echo "Wrote $IPA"
