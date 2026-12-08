#!/usr/bin/env bash
# Build the store versions of the app and check that they can start.
#
#   ./scripts/build_release.sh android    # App Bundle
#   ./scripts/build_release.sh ios        # .app without code signing; also run
#                                         # this before archiving in Xcode, which
#                                         # reuses the settings it writes
#
# A bare `flutter build --release` compiles, but leaves out the Supabase
# settings, so the app only shows its startup error screen. Use this instead.
#
# Reads SUPABASE_URL and SUPABASE_ANON_KEY (or the NEXT_PUBLIC_ names) from
# .env and never prints them. Native Maps keys come from Gradle / Secrets.xcconfig.
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET="${1:-}"
[[ "$TARGET" == android || "$TARGET" == ios ]] || { echo "Usage: $0 android|ios"; exit 1; }
[[ -f .env ]] || { echo "Error: .env not found."; exit 1; }

read_env() {
  grep "^$1=" .env | head -1 | cut -d= -f2- \
    | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//" || true
}
URL="$(read_env SUPABASE_URL)"; URL="${URL:-$(read_env NEXT_PUBLIC_SUPABASE_URL)}"
KEY="$(read_env SUPABASE_ANON_KEY)"; KEY="${KEY:-$(read_env NEXT_PUBLIC_SUPABASE_ANON_KEY)}"

[[ "$URL" == https://* ]] || { echo "Error: SUPABASE_URL is missing from .env."; exit 1; }
# Legacy JWT keys are disabled, and a secret key must never ship in an app.
[[ "$KEY" == sb_publishable_* ]] || { echo "Error: SUPABASE_ANON_KEY must be a publishable key (sb_publishable_…)."; exit 1; }

DEFINES=(--dart-define=SUPABASE_URL="$URL" --dart-define=SUPABASE_ANON_KEY="$KEY" --dart-define=APP_ENV=production)
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

if [[ "$TARGET" == android ]]; then
  flutter build appbundle --release "${DEFINES[@]}"
  ARTIFACT=build/app/outputs/bundle/release/app-release.aab
  unzip -q "$ARTIFACT" -d "$WORK"
  BINARIES=("$WORK"/base/lib/*/libapp.so)
else
  flutter build ios --release --no-codesign "${DEFINES[@]}"
  ARTIFACT=build/ios/iphoneos/Runner.app
  cp -R "$ARTIFACT" "$WORK/"
  BINARIES=("$WORK/Runner.app/Frameworks/App.framework/App")
fi

echo "Checking $ARTIFACT..."
for b in "${BINARIES[@]}"; do
  LC_ALL=C grep -aqF -- "$URL" "$b" || { echo "FAIL: no Supabase URL in ${b#"$WORK"/}"; exit 1; }
  LC_ALL=C grep -aqF -- "$KEY" "$b" || { echo "FAIL: no Supabase key in ${b#"$WORK"/}"; exit 1; }
done
# The bare "sb_secret_" prefix is fine (the client library contains it); a value is not.
if LC_ALL=C grep -raqE 'sb_secret_[A-Za-z0-9]{8}|eyJhbGciOi[A-Za-z0-9_-]{10,}\.eyJ' "$WORK"; then
  echo "FAIL: a secret key or legacy JWT is inside the app"; exit 1
fi
if [[ -n "$(find "$WORK" -name '.env*' -print -quit)" ]]; then
  echo "FAIL: an .env file is inside the app"; exit 1
fi
echo "OK: the app contains its Supabase settings and no secret keys."
