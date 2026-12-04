#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p engines models
clone(){ if [ ! -d "$2/.git" ]; then git clone --depth 1 "$1" "$2"; fi; }
clone https://github.com/ggml-org/llama.cpp.git engines/llama.cpp
clone https://github.com/ggml-org/whisper.cpp.git engines/whisper.cpp
cmake -S engines/llama.cpp -B engines/llama.cpp/build -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_OPENMP=OFF -DGGML_LLAMAFILE=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF
cmake --build engines/llama.cpp/build --target llama-server --parallel 2
cmake -S engines/whisper.cpp -B engines/whisper.cpp/build -G Ninja -DCMAKE_BUILD_TYPE=Release -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF
cmake --build engines/whisper.cpp/build --target whisper-cli --parallel 2
bash engines/whisper.cpp/models/download-ggml-model.sh base-q5_1 "$PWD/models"
if [ ! -f .env ]; then echo "Primeiro instale pelo install-termux.sh"; exit 1; fi
node --input-type=module - <<'JS'
import fs from 'node:fs';let s=fs.readFileSync('.env','utf8');
for(const [key,value] of Object.entries({WHISPER_BIN:process.cwd()+'/engines/whisper.cpp/build/bin/whisper-cli',WHISPER_MODEL:process.cwd()+'/models/ggml-base-q5_1.bin'})){s=s.replace(new RegExp('^'+key+'=.*$','m'),key+'='+value);}
fs.writeFileSync('.env',s,{mode:0o600});
JS
printf 'llama.cpp %s\nwhisper.cpp %s\n' "$(git -C engines/llama.cpp rev-parse HEAD)" "$(git -C engines/whisper.cpp rev-parse HEAD)" > engines/versions.txt
echo "Motores compilados. A primeira abertura de start.sh baixa o modelo de visão/texto."
