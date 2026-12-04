#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Recebe texto e caminho WAV. Uma voz própria/autorizada pode ser colocada em data/voice.wav.
# Somente quando o arquivo data/voice-authorized existe após autorização expressa.
out="$2"; target="/aruna/data/$(basename "$out")"
voice="rafael"
if [[ -s data/voice.wav && -f data/voice-authorized ]]; then voice="/aruna/data/voice.wav"; fi
proot-distro login debian --bind "$PWD:/aruna" -- /opt/aruna-voice/bin/pocket-tts generate --language portuguese --voice "$voice" --text "$1" --output-path "$target"
