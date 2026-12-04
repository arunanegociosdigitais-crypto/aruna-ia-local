#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ -f .env ]] || { echo "Execute bash install-termux.sh primeiro"; exit 1; }
if command -v termux-wake-lock >/dev/null; then termux-wake-lock || true; fi
pid=""
cleanup(){ if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi; }
trap cleanup EXIT
trap 'exit 130' INT TERM
if [[ -x engines/llama.cpp/build/bin/llama-server ]]; then
 ram=$(awk '/MemTotal/{print $2}' /proc/meminfo)
 if (( ram >= 6500000 )); then default_model="ggml-org/Qwen2.5-VL-3B-Instruct-GGUF"; elif ((ram >= 4000000)); then default_model="ggml-org/Qwen2-VL-2B-Instruct-GGUF"; else default_model="ggml-org/SmolVLM-500M-Instruct-GGUF"; fi
 model="${MODEL_REPO:-$default_model}"
 echo "Iniciando modelo local $model (a primeira execução baixa os pesos)."
 engines/llama.cpp/build/bin/llama-server -hf "$model" --host 127.0.0.1 --port 8080 -c 4096 -t 3 >data/llama.log 2>&1 &
 pid=$!
else
 echo "Motor local não instalado. O painel abre, mas a IA não responderá até instalar/configurar o motor."
fi
npm start
