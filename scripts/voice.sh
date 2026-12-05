#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Recebe texto e caminho WAV. Uma voz própria/autorizada pode ser colocada em data/voice.wav.
# Somente quando o arquivo data/voice-authorized existe após autorização expressa.
out="$2"; outdir="$(cd "$(dirname "$out")" && pwd)"; target="/aruna-voice-output/$(basename "$out")"
voice="rafael"
if [[ -s data/voice.wav && -f data/voice-authorized ]]; then voice="/aruna/data/voice.wav"; fi
native="$PWD/engines/pocket-tts-native/venv/bin/pocket-tts"
if [[ -x "$native" && -f "$PWD/engines/pocket-tts-native/.aruna-verified" ]]; then
  native_voice="rafael"
  if [[ -s data/voice.wav && -f data/voice-authorized ]]; then native_voice="$PWD/data/voice.wav"; fi
  exec "$native" generate --language portuguese --voice "$native_voice" --text "$1" --output-path "$out" --device cpu
fi
proot-distro login debian --bind "$PWD:/aruna" --bind "$outdir:/aruna-voice-output" -- /opt/aruna-voice/bin/pocket-tts generate --language portuguese --voice "$voice" --text "$1" --output-path "$target"
