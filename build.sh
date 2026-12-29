#!/bin/bash
# Builds build/mestre-launcher.apk without Gradle (Git Bash on Windows).
set -euo pipefail
cd "$(dirname "$0")"

DEV="${ANDROID_DEV:-/d/android-dev}"
JDK="$DEV/jdk17/bin"
TOOLS="$DEV/sdk/build-tools/33.0.2"
PLATFORM="$(cygpath -m "$DEV/sdk/platforms/android-33/android.jar")"
LAMBDA_STUBS="$(cygpath -m "$TOOLS/core-lambda-stubs.jar")"
OUT=build
APK="$OUT/mestre-launcher.apk"
KEYSTORE=keystore/sideload.jks
# Neither the key nor its password go to the repository. Without them a new pair is made.
PASSWORD_FILE=keystore/password.txt

export TMP="$(cygpath -w "$DEV/tmp")" TEMP="$(cygpath -w "$DEV/tmp")"

rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/dex" keystore

# The page plays whatever media is in the folder, in name order.
mkdir -p assets/www/pet
(
  cd assets/www/pet
  printf 'window.PET_FILES = [' > files.js
  for f in $(ls | grep -Ei '\.(webm|mp4|webp|png|jpg)$' | sort -V); do printf '"%s",' "$f"; done >> files.js
  printf '];\n' >> files.js
)

# What goes into the APK is a copy of the page translated for old WebViews.
cp -r assets "$OUT/assets"
NODE_PATH="$(cygpath -w "${THREE_DIR:-$DEV/work/three}/node_modules")" node tools/legacy/build_legacy.js "$OUT/assets/www"

"$TOOLS/aapt2.exe" compile --dir res -o "$OUT/res.zip"
"$TOOLS/aapt2.exe" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest AndroidManifest.xml --java "$OUT/gen" \
  "$OUT/res.zip"

"$JDK/javac.exe" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -bootclasspath "$PLATFORM;$LAMBDA_STUBS" \
  -d "$OUT/classes" $(find src "$OUT/gen" -name '*.java')

# d8.bat and apksigner.bat do not work with JDK 17, so both run from their jars.
"$JDK/java.exe" -cp "$(cygpath -m "$TOOLS/lib/d8.jar")" com.android.tools.r8.D8 --release --min-api 21 \
  --lib "$PLATFORM" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
"$JDK/jar.exe" uf "$OUT/base.apk" -C "$OUT/dex" classes.dex
# aapt2 -A writes nested assets with backslashes on Windows, which Android cannot open.
"$JDK/jar.exe" u0f "$OUT/base.apk" -C "$OUT" assets

"$TOOLS/zipalign.exe" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"

if [ ! -f "$KEYSTORE" ]; then
  od -An -N16 -tx1 /dev/urandom | tr -d '[:space:]' > "$PASSWORD_FILE"
  "$JDK/keytool.exe" -genkeypair -keystore "$KEYSTORE" -alias sideload -storepass:file "$PASSWORD_FILE" -keypass:file "$PASSWORD_FILE" \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Sideload"
fi
"$JDK/java.exe" -jar "$(cygpath -m "$TOOLS/lib/apksigner.jar")" sign --ks "$KEYSTORE" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --ks-pass "file:$PASSWORD_FILE" --out "$APK" "$OUT/aligned.apk"
"$JDK/java.exe" -jar "$(cygpath -m "$TOOLS/lib/apksigner.jar")" verify --verbose --min-sdk-version 21 "$APK" | head -4

rm -rf "$OUT/assets" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/res.zip" "$OUT/base.apk" "$OUT/aligned.apk"
ls -l "$APK"
