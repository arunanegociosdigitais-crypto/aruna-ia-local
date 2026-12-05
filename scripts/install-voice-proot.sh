#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .env ]] || { echo "Instale a central primeiro."; exit 1; }
# O Pocket TTS depende de PyTorch: instalamos em Debian proot, não no Python Android nativo.
pkg install -y proot-distro
if ! proot-distro login debian -- true; then proot-distro install debian; fi
proot-distro login debian --bind "$PWD:/aruna" -- bash -lc 'set -e; apt-get update; apt-get install -y git python3 python3-venv ffmpeg; python3 -m venv /opt/aruna-voice; /opt/aruna-voice/bin/pip install --upgrade pip; /opt/aruna-voice/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu; if [ ! -d /aruna/engines/pocket-tts/.git ]; then git clone --depth 1 https://github.com/kyutai-labs/pocket-tts.git /aruna/engines/pocket-tts; fi; /opt/aruna-voice/bin/pip install /aruna/engines/pocket-tts; /opt/aruna-voice/bin/pocket-tts generate --help'
node --input-type=module - <<'JS'
import fs from 'node:fs';let s=fs.readFileSync('.env','utf8').replace(/^TTS_COMMAND=.*$/m,'TTS_COMMAND='+process.cwd()+'/scripts/voice-proot.sh');fs.writeFileSync('.env',s,{mode:0o600});
JS
echo "Voz local instalada se todos os comandos passaram. Teste antes de ativar no WhatsApp."
