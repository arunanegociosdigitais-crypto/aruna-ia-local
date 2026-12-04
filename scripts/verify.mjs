/** Non-destructive live diagnostics. No live payment, order or WhatsApp message is created. */
import {mkdtemp,rm,readFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {localAI,catalog,webSearch,supplierSearch,transcribe,synthesize,jsonFetch} from '../core.mjs';
const run=promisify(execFile),env=process.env,rows=[];
const dir=await mkdtemp(path.join(tmpdir(),'aruna-verifica-'));
async function check(name,configured,work){
 if(!configured){rows.push({test:name,status:'PENDENTE',detail:'Não configurado ou requer amostra.'});return;}
 try{const detail=await work();rows.push({test:name,status:'OK',detail:String(detail||'Verificado')});}
 catch(e){rows.push({test:name,status:'FALHA',detail:e?.code==='ENOENT'?'Motor ou comando não encontrado.':'Não respondeu ou resposta inválida; revise a configuração.'});}
}
const audio=process.argv[2];
try{
 await check('Node SQLite e Baileys',true,async()=>{await import('node:sqlite');const b=await import('@whiskeysockets/baileys');if(typeof b.default!=='function')throw Error();return process.version+' / '+process.arch;});
 await check('FFmpeg',true,async()=>{await run('ffmpeg',['-version']);return 'Executável real acessível';});
 await check('IA texto local',true,async()=>{const answer=await localAI([{role:'user',content:'Responda somente com a palavra ARUNA.'}]);if(!/aruna/i.test(answer))throw Error();return 'Resposta real do modelo';});
 await check('IA visão local',true,async()=>{const pic=path.join(dir,'red.png');await run('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c=red:s=224x224','-frames:v','1','-threads','1',pic]);const img=(await readFile(pic)).toString('base64');const r=await localAI([{role:'user',content:[{type:'text',text:'Qual é a cor predominante desta imagem? Responda em português.'},{type:'image_url',image_url:{url:'data:image/png;base64,'+img}}]}]);if(!/vermelh/i.test(r))throw Error();return 'Modelo identificou a cor de uma imagem gerada localmente';});
 await check('Whisper transcrição',Boolean(env.WHISPER_BIN&&env.WHISPER_MODEL&&audio),async()=>{await access(audio);const isolated=path.join(dir,'sample');await (await import('node:fs/promises')).copyFile(audio,isolated);const r=await transcribe(isolated);if(!r.trim())throw Error();return 'Áudio de teste transcrito; confira a fidelidade no painel';});
 await check('TTS áudio local',Boolean(env.TTS_COMMAND),async()=>{const out=await synthesize('Teste de áudio da Aruna.',path.join(dir,'speech'));const r=await run('ffprobe',['-v','error','-show_entries','stream=codec_name','-of','csv=p=0',out]);if(!r.stdout.includes('opus'))throw Error();return 'Áudio Opus sintetizado e decodificável; qualidade da voz requer escuta';});
 await check('Shopify catálogo autenticado',Boolean(env.SHOPIFY_SHOP&&env.SHOPIFY_TOKEN),async()=>{const r=await catalog('capa');if(!Array.isArray(r))throw Error();return 'Consulta real concluída ('+r.length+' resultados)';});
 await check('Mercado Pago credencial',Boolean(env.MP_TOKEN),async()=>{const r=await jsonFetch('https://api.mercadopago.com/users/me',{headers:{Authorization:'Bearer '+env.MP_TOKEN},redirect:'error'});if(!r.id)throw Error();return 'Credencial aceita, sem gerar cobrança';});
 await check('Pesquisa web real',Boolean(env.SEARCH_URL||env.SEARCH_COMMAND),async()=>{const r=await webSearch('Honda Civic chave automotiva');if(!Array.isArray(r)||!r.some(x=>x.url))throw Error();return r.length+' resultados';});
 await check('Pesquisa fornecedor real',Boolean(env.SUPPLIER_SEARCH_URL||env.SEARCH_COMMAND),async()=>{const r=await supplierSearch('capa chave Honda Civic');if(!Array.isArray(r)||!r.some(x=>x.url&&x.cost!=null&&Number.isFinite(Number(x.cost))))throw Error();return 'Produtos com preço retornado; frete, variante e direito de imagem requerem confirmação';});
 await check('WhatsApp sessão conectada',Boolean(env.ADMIN_TOKEN),async()=>{const r=await jsonFetch('http://127.0.0.1:'+(env.PORT||8765)+'/api/state',{headers:{Authorization:'Bearer '+env.ADMIN_TOKEN},timeout:5000});if(r.status?.whatsapp!=='conectado')throw Error();return 'Sessão conectada, sem enviar mensagem';});
}finally{await rm(dir,{recursive:true,force:true});}
console.table(rows);
console.log('O diagnóstico não testa envio real, cobrança, revisão das fotos, qualidade de voz ou criação de pedido. Esses testes exigem ambiente de homologação/ação autorizada.');
if(rows.some(r=>r.status!=='OK'))process.exitCode=2;
