#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 installation}"
export PATH="$JAVA_HOME/bin:$PATH"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
platform="${ANDROID_PLATFORM_JAR:-$sdk/platforms/android-35/android.jar}"
tools="${ANDROID_BUILD_TOOLS_DIR:-$sdk/build-tools/35.0.0}"
cache="${SBT_CACHE:-$root/.cache}"
python3 tools/fetch.py --android
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,dex,assets,lib/arm64-v8a} dist
cp -R web "$tmp/assets/web"
cp -R licenses "$tmp/assets/licenses"
cp LICENSE "$tmp/assets/licenses/MIT.txt"
cp "$cache/en-us-0.15.zip" "$tmp/assets/en.zip"
cp "$cache/cn-0.22.zip" "$tmp/assets/zh.zip"
cp "$cache/ja-0.22.zip" "$tmp/assets/ja.zip"
for dep in vosk jna; do
  unzip -p "$cache/$dep.aar" classes.jar > "$tmp/$dep.jar"
done
unzip -p "$cache/vosk.aar" jni/arm64-v8a/libvosk.so > "$tmp/lib/arm64-v8a/libvosk.so"
unzip -p "$cache/jna.aar" jni/arm64-v8a/libjnidispatch.so > "$tmp/lib/arm64-v8a/libjnidispatch.so"
javac --release 8 -encoding UTF-8 -classpath "$platform:$tmp/jna.jar:$tmp/vosk.jar" -d "$tmp/classes" android/src/org/spokenbeast/trainer/*.java
jar cf "$tmp/game.jar" -C "$tmp/classes" .
"$tools/d8" --release --min-api 26 --lib "$platform" --output "$tmp/dex" "$tmp/game.jar" "$tmp/vosk.jar" "$tmp/jna.jar"
"$tools/aapt" package -f -M android/AndroidManifest.xml -S android/res -A "$tmp/assets" -I "$platform" -F "$tmp/game.apk"
(cd "$tmp/dex" && zip -q "$tmp/game.apk" classes.dex)
(cd "$tmp" && zip -q game.apk lib/arm64-v8a/*.so)
"$tools/zipalign" -f 4 "$tmp/game.apk" "$tmp/aligned.apk"
key="${ANDROID_DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
if [[ ! -f "$key" ]]; then
  mkdir -p "$(dirname "$key")"
  keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias androiddebugkey -dname 'CN=Android Debug,O=Android,C=US' -keyalg RSA -keysize 2048 -validity 10000
fi
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --v4-signing-enabled false --out dist/spoken-beast-trainer-arm64.apk "$tmp/aligned.apk"
"$tools/apksigner" verify dist/spoken-beast-trainer-arm64.apk
