#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .env ]] || { echo "Instale a central primeiro."; exit 1; }
if [[ "${1:-}" == "--proot" ]]; then
  exec bash scripts/install-voice-proot.sh
fi
command -v pkg >/dev/null || { echo "Execute no Termux nativo."; exit 1; }
[[ "$(uname -m)" == aarch64 ]] || { echo "A receita nativa foi criada para Android aarch64. Use --proot somente se compatível."; exit 1; }
# Recipe reviewed upstream: native Termux execution reported on Pixel 9 Pro XL.
REPO=https://github.com/Thr45hx/pocket-tts-termux-native.git
REV=f3de68b7c0d841e07b6a369ffd3b810ff983f8f7
BLOB=de8d2d2cdf5775dbf78a206fa06a837807829d07
BASE="$PWD/engines/pocket-tts-native-recipe"
BUILD="$PWD/engines/pocket-tts-native"
mkdir -p "$BASE" "$BUILD"
if [[ ! -d "$BASE/.git" ]]; then git -C "$BASE" init -q; fi
if ! git -C "$BASE" cat-file -e "$REV^{commit}" 2>/dev/null; then
  git -C "$BASE" fetch --depth 1 "$REPO" "$REV"
fi
# Extract only the exact reviewed installer; don't execute mutable main.
recipe="$BASE/install-reviewed.sh"
git -C "$BASE" show "$REV:install.sh" > "$recipe"
[[ "$(git hash-object "$recipe")" == "$BLOB" ]] || { echo "A receita não corresponde ao código conferido."; exit 1; }
rm -f "$BUILD/.aruna-verified"
bash "$recipe" "$BUILD"
voice="$BUILD/venv/bin/pocket-tts"
[[ -x "$voice" ]] || { echo "Motor de voz não instalado."; exit 1; }
# Run a real local generation before registering the engine. No customer data or sample clone.
testdir="$(mktemp -d)"
trap 'rm -rf "$testdir"' EXIT
"$voice" generate --language portuguese --voice rafael --text "Teste da central Aruna." --output-path "$testdir/voice.wav" --device cpu
codec="$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$testdir/voice.wav")"
[[ -n "$codec" && -s "$testdir/voice.wav" ]] || { echo "Síntese não passou na verificação; motor não será ativado."; exit 1; }
printf "%s\n" "$REV" > "$BUILD/.aruna-verified"
node --input-type=module - <<'JS'
import fs from 'node:fs';let s=fs.readFileSync('.env','utf8').replace(/^TTS_COMMAND=.*$/m,'TTS_COMMAND='+process.cwd()+'/scripts/voice.sh');fs.writeFileSync('.env',s,{mode:0o600});
JS
echo "Pocket TTS nativo: sintetizou áudio em português e arquivo foi reconhecido pelo FFprobe."
echo "Clonagem exige amostra própria/autorizada e, se necessário, aceite dos termos do modelo no Hugging Face."
