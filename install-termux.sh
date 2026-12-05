#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v pkg >/dev/null; then echo "Execute no Termux nativo (não dentro do Debian)."; exit 1; fi
pkg update -y
pkg install -y nodejs-lts git ffmpeg clang cmake ninja curl
node -e 'require("node:sqlite")' >/dev/null
umask 077
npm ci --no-audit --no-fund
# Sharp's upstream package supports WASM fallback for Android when its native
# platform binary is absent. Verify real image conversion before enabling media.
sharp_test() { node --input-type=module -e "import sharp from 'sharp';const b=await sharp({create:{width:16,height:16,channels:3,background:'red'}}).jpeg().toBuffer();if(b.length<10)process.exit(1)"; }
if ! sharp_test; then
  npm install --no-save --package-lock=false --no-audit --no-fund @img/sharp-wasm32@0.35.6
  sharp_test
fi
mkdir -p data engines models
if [ ! -f .env ]; then
 cp .env.example .env
 token="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
 sed -i "s/^ADMIN_TOKEN=.*/ADMIN_TOKEN=$token/" .env
fi
chmod 600 .env
npm test
echo "Painel instalado. Chave administrativa: $(sed -n 's/^ADMIN_TOKEN=//p' .env)"
echo "Para compilar os motores locais de IA: bash scripts/install-engines.sh"
echo "Para configurar serviços: bash scripts/configure.sh"
echo "Para abrir o painel: bash start.sh"

if [[ "${1:-}" == "--complete" ]]; then
  bash scripts/install-engines.sh
  bash scripts/install-search.sh
  bash scripts/install-voice.sh
fi
