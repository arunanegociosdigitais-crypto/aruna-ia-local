#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f .env ]] || { echo "Execute o instalador antes."; exit 1; }
echo "Configuração local. Pressione Enter para manter uma configuração existente."
for key in SHOPIFY_SHOP SHOPIFY_TOKEN SHOPIFY_API_VERSION SEARCH_URL SUPPLIER_SEARCH_URL SUPPLIER_TOKEN WEBHOOK_SECRET MP_TOKEN MP_NOTIFICATION_URL SHOPIFY_REGISTER_PAID OUTBOUND_WEBHOOK_URL OUTBOUND_WEBHOOK_SECRET OUTBOUND_WEBHOOK_EVENTS; do
 if [[ "$key" == *_TOKEN || "$key" == *_SECRET ]]; then read -rs -p "$key: " value; echo; else read -r -p "$key: " value; fi
 if [[ -n "$value" ]]; then
  KEY="$key" VALUE="$value" node --input-type=module - <<'JS'
import fs from 'node:fs';const k=process.env.KEY,v=process.env.VALUE;if(/["\r\n]/.test(v))throw Error('Valor contém caractere não permitido');let s=fs.readFileSync('.env','utf8');s=s.replace(new RegExp('^'+k+'=.*$','m'),k+'="'+v+'"');fs.writeFileSync('.env',s,{mode:0o600});
JS
 fi
done
echo "Reinicie o painel para aplicar."
