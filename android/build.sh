#!/usr/bin/env bash
# A+ DECO 입금알림 APK 빌드 (Android SDK build-tools 35 + platform 34 필요)
# 사용: ANDROID_HOME=/경로/android-sdk ./build.sh
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android}}"
BT="$SDK/build-tools/${BUILD_TOOLS:-35.0.0}"
JAR="$SDK/platforms/android-34/android.jar"
OUT=build
rm -rf "$OUT" && mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

"$BT/aapt2" compile --dir res -o "$OUT/res.zip"
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml -o "$OUT/base.apk" --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 34 --version-code 1 --version-name 1.0 "$OUT/res.zip"

javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java') 2>&1 | grep -v "warning: \[options\]" || true
"$BT/d8" --lib "$JAR" --min-api 24 --release --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')

cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && zip -q -j ../unsigned.apk classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

# 서명 키가 없으면 생성 (업데이트 설치하려면 같은 키를 계속 써야 해요)
if [ ! -f release.keystore ]; then
  keytool -genkeypair -keystore release.keystore -storepass aplusdeco -keypass aplusdeco -alias deco \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=APlus DECO, O=APlus DECO, C=KR" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks release.keystore --ks-pass pass:aplusdeco --key-pass pass:aplusdeco \
  --out "$OUT/aplus-deco-deposit.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$OUT/aplus-deco-deposit.apk"
mkdir -p ../public/app && cp "$OUT/aplus-deco-deposit.apk" ../public/app/ && node ../scripts/gen-asset-map.mjs
echo "✔ ../public/app/aplus-deco-deposit.apk"
