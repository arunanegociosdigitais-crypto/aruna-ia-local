#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
pkg install -y proot-distro
proot-distro login debian -- true 2>/dev/null || proot-distro install debian
proot-distro login debian -- bash -lc 'apt-get update && apt-get install -y python3 python3-venv chromium && python3 -m venv /opt/aruna-search && /opt/aruna-search/bin/pip install ddgs playwright'
node --input-type=module - <<'JS'
import fs from 'node:fs';let s=fs.readFileSync('.env','utf8');s=s.replace(/^SEARCH_COMMAND=.*$/m,'SEARCH_COMMAND='+process.cwd()+'/scripts/search.sh');fs.writeFileSync('.env',s,{mode:0o600});
JS
