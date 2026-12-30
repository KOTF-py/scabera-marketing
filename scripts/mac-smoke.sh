#!/bin/bash
# Private, interactive native check. Launch through macOS with a fresh profile.
set -euo pipefail
umask 077
if [[ "$(/usr/bin/uname -s)" != Darwin ]]; then
  echo "This check needs macOS." >&2
  exit 1
fi
cd "$(dirname "$0")"
arch=x64
if [[ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null || true)" == 1 ]]; then arch=arm64; fi
if [[ ! -f SHA256SUMS.txt ]]; then echo "Keep this script beside the trusted private build checksums." >&2; exit 1; fi
work=$(/usr/bin/mktemp -d "$HOME/Scabera-check.XXXXXXXX")
echo "Private test folder $work"
echo "Use test data only. Quit the app with Command-Q after checking its window."
echo "If macOS blocks launch, stop here and record the warning. Keep Gatekeeper enabled."
edition=Marketing
name="Scabera $edition"
matches=(Scabera-"$edition"-*-mac-"$arch"-private.zip)
if [[ ! -e "$matches" ]]; then echo "Missing $arch ZIP for $name." >&2; exit 1; fi
if [[ ${#matches[@]} != 1 ]]; then echo "Choose one build for $name." >&2; exit 1; fi
archive=$matches
expected=$(/usr/bin/awk -v file="$archive" '$2 == file {print $1}' SHA256SUMS.txt)
actual=$(/usr/bin/shasum -a 256 "$archive" | /usr/bin/awk '{print $1}')
if [[ "$expected" != "$actual" ]]; then echo "Checksum failure for $archive" >&2; exit 1; fi
/usr/bin/ditto -x -k "$archive" "$work"
app="$work/$name.app"
exe="$app/Contents/MacOS/$name"
profile="$work/$edition-profile"
/bin/mkdir "$profile"
[[ -x "$exe" && -L "$app/Contents/Frameworks/Electron Framework.framework/Versions/Current" ]]
/usr/bin/plutil -lint "$app/Contents/Info.plist"
/usr/bin/file "$exe"
echo "First launch of $name. Check the model picker and save an example with a local model if available."
/usr/bin/open -n -W "$app" --args "--user-data-dir=$profile"
[[ -s "$profile/history.key" && -s "$profile/history.protected.sqlite" ]] || { echo "No protected test profile. Check the startup error." >&2; exit 1; }
before=$(/usr/bin/shasum -a 256 "$profile/history.key")
echo "Reopening $name. Confirm your example remains readable, then quit."
/usr/bin/open -n -W "$app" --args "--user-data-dir=$profile"
[[ "$before" == "$(/usr/bin/shasum -a 256 "$profile/history.key")" ]] || { echo "Profile key changed." >&2; exit 1; }
echo "Protected database created and wrapped key unchanged for $name. Check the window and content manually."
echo "Checked $name. Keep the test folder private. Signing and release checks are separate."
