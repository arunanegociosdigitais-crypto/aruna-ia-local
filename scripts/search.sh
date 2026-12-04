#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
exec proot-distro login debian --bind "$PWD:/aruna-search" -- /opt/aruna-search/bin/python /aruna-search/search.py "$@"
