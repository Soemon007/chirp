#!/bin/bash
# For a cloud Mac: allows speech recognition without anybody to click Allow, and records the two commands.
set -euo pipefail
db="$HOME/Library/Application Support/com.apple.TCC/TCC.db"
for client in dev.chirp.app dev.chirp.app.hey; do
  sqlite3 "$db" "insert or replace into access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) values ('kTCCServiceSpeechRecognition', '$client', 0, 2, 3, 1, 'UNUSED', 0)"
done
for client in /bin/bash /opt/hca/hosted-compute-agent /usr/local/opt/runner/provisioner/provisioner; do
  sqlite3 "$db" "insert or replace into access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) values ('kTCCServiceSpeechRecognition', '$client', 1, 2, 3, 1, 'UNUSED', 0)"
done
say -o "$1" --file-format=WAVE --data-format=LEI16@24000 'Okay, that works now. [[slnc 3000]] Hey Chirp, take a screenshot. [[slnc 9000]] Hey Chirp, record a clip. [[slnc 4000]]'
