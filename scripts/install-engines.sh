#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .env ]] || { echo "Primeiro instale pelo install-termux.sh"; exit 1; }
command -v pkg >/dev/null || { echo "Execute no Termux nativo."; exit 1; }
mkdir -p engines models
# Install from the official Termux repository instead of compiling llama.cpp.
# Source: https://github.com/termux/termux-packages/blob/master/packages/llama-cpp/build.sh
pkg install -y llama-cpp
if command -v llama-server >/dev/null; then
  llama-server --help >/dev/null 2>&1
elif command -v llama >/dev/null; then
  llama serve --help >/dev/null 2>&1
else
  echo "Pacote llama-cpp instalado, mas o servidor não foi localizado."; exit 1
fi
# Use an upstream release, not the mutable master branch.
# CPU only: Android user reports demonstrate CPU transcription; Vulkan varies by device.
WHISPER_REF=v1.9.6
WHISPER_DIR="$PWD/engines/whisper.cpp-$WHISPER_REF"
if [[ ! -d "$WHISPER_DIR/.git" ]]; then
  git clone --depth 1 --branch "$WHISPER_REF" https://github.com/ggml-org/whisper.cpp.git "$WHISPER_DIR"
fi
[[ "$(git -C "$WHISPER_DIR" describe --tags --exact-match HEAD)" == "$WHISPER_REF" ]] || { echo "Versão Whisper inesperada"; exit 1; }
cmake -S "$WHISPER_DIR" -B "$WHISPER_DIR/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF -DGGML_VULKAN=OFF -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF
cmake --build "$WHISPER_DIR/build" --target whisper-cli --parallel 2
MODEL="$PWD/models/ggml-base-q5_1.bin"
if [[ ! -s "$MODEL" ]]; then
  curl -fL --retry 4 --retry-delay 3 --output "$MODEL.part" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin
  mv "$MODEL.part" "$MODEL"
fi
# Real engine self-test on the phone, using the public sample from the official release.
testdir="$(mktemp -d)"
trap 'rm -rf "$testdir"' EXIT
"$WHISPER_DIR/build/bin/whisper-cli" -m "$MODEL" -f "$WHISPER_DIR/samples/jfk.wav" -l en -otxt -of "$testdir/jfk"
grep -qi 'country' "$testdir/jfk.txt" || { echo "Whisper não passou no teste de transcrição. Não será ativado."; exit 1; }
WHISPER_BIN="$WHISPER_DIR/build/bin/whisper-cli" WHISPER_MODEL="$MODEL" node --input-type=module - <<'JS'
import fs from 'node:fs';let s=fs.readFileSync('.env','utf8');
for(const key of ['WHISPER_BIN','WHISPER_MODEL']){s=s.replace(new RegExp('^'+key+'=.*$','m'),key+'='+process.env[key]);}
fs.writeFileSync('.env',s,{mode:0o600});
JS
printf 'llama-cpp Termux: %s\nwhisper.cpp %s %s\n' "$(dpkg-query -W -f='${Version}' llama-cpp)" "$WHISPER_REF" "$(git -C "$WHISPER_DIR" rev-parse HEAD)" > engines/versions.txt
echo "Llama.cpp instalado do Termux oficial; Whisper passou na transcrição de amostra no aparelho."
