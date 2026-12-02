#!/bin/sh
# Run as the owner of the existing media bridge. Pair only the named chest.
set -eu
serial=${1:?Pass the paired chest serial shown by adb devices -l}
base=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
umask 077
token_file="$HOME/.config/spoken-beast-trainer/mic-token"
test -s "$HOME/xiaofang-media-bridge/key"
test "$(adb -s "$serial" get-state)" = device
adb -s "$serial" shell pm path org.spokenbeast.trainer | grep -q '^package:'
install -d "$HOME/.config/spoken-beast-trainer" "$HOME/.local/share/spoken-beast-trainer" "$HOME/.config/systemd/user"
python3 - "$token_file" <<'PY'
import os, secrets, sys
try:
    fd = os.open(sys.argv[1], os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
except FileExistsError:
    pass
else:
    with os.fdopen(fd, 'w') as token:
        token.write(secrets.token_hex(32) + '\n')
PY
dest="$HOME/.local/share/spoken-beast-trainer"
install -m 600 "$base/relay.py" "$dest/relay.py"
install -d "$dest/audio"
install -m 600 "$base"/../../web/audio/*.wav "$dest/audio/"
install -m 600 "$base/spoken-beast-trainer-mic.service" "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable spoken-beast-trainer-mic.service
systemctl --user restart spoken-beast-trainer-mic.service
systemctl --user is-active --quiet spoken-beast-trainer-mic.service
token=$(cat "$token_file")
case "$token" in ''|*[!a-f0-9]*) exit 1;; esac
[ "${#token}" = 64 ]
printf 'am broadcast -n org.spokenbeast.trainer/.MicProvisionReceiver -a org.spokenbeast.trainer.PROVISION --es token %s\n' "$token" |
    adb -s "$serial" shell -T | grep -q 'result=-1'
echo "Chest paired with the onboard microphone."
