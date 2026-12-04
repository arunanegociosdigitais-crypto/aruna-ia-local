import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,rm,mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHmac} from 'node:crypto';
import http from 'node:http';
import QRCode from 'qrcode';
import {dbOpen,contact,message,canFollowup,transcribe,synthesize} from './core.mjs';
import {paymentSchema,createPayment,checkPayment} from './payments.mjs';
import {webhookSchema} from './webhooks.mjs';
const project=path.dirname(fileURLToPath(import.meta.url)),token='test-admin-only-1234567890123456',secret='integration-hmac';
async function temporary(fn){const dir=await mkdtemp(path.join(tmpdir(),'aruna-test-'));try{return await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
async function boot(dir,extra={}){
 const cp=spawn(process.execPath,[path.join(project,'server.mjs')],{cwd:dir,env:{...Object.fromEntries(['PATH','HOME','PREFIX','TMPDIR','LD_LIBRARY_PATH','LD_PRELOAD'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),PORT:'0',ADMIN_TOKEN:token,WEBHOOK_SECRET:secret,...extra},stdio:['ignore','pipe','pipe']});
 const base=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>{cp.kill();reject(Error('Servidor não iniciou: '+log));},10000);cp.stdout.on('data',d=>{log+=d;const hit=log.match(/http:\/\/127\.0\.0\.1:\d+/);if(hit){clearTimeout(timer);resolve(hit[0]);}});cp.stderr.on('data',d=>{log+=d;});cp.once('exit',()=>{clearTimeout(timer);reject(Error('Servidor encerrou: '+log));});});
 const call=async(p,b,headers={})=>{const res=await fetch(base+p,{method:b===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},body:b===undefined?undefined:Buffer.isBuffer(b)?b:JSON.stringify(b)});return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')};};
 return {base,call,stop:()=>new Promise(r=>{if(cp.exitCode!==null)return r();cp.once('exit',r);cp.kill();})};
}
test('HTTP real: login, agenda, consentimento, histórico, preço, webhook, voz e persistência no reinício',async()=>temporary(async dir=>{
 await mkdir(path.join(dir,'data'));await copyFile(path.join(project,'panel.html'),path.join(dir,'panel.html'));
 const db=dbOpen(path.join(dir,'data','aruna.sqlite'));contact(db,'5511999999999@s.whatsapp.net','Cliente teste');message(db,'m1','5511999999999@s.whatsapp.net','user','Civic 2015');db.close();
 const id='5511999999999@s.whatsapp.net';
 let app=await boot(dir);
 try{
 assert.equal((await fetch(app.base+'/')).status,200);
 assert.equal((await app.call('/api/state',undefined,{Authorization:''})).status,401);
 assert.equal((await app.call('/api/login',{token:'errado'})).status,401);
 assert.match((await app.call('/api/login',{token})).cookie,/HttpOnly/);
 assert.equal((await app.call('/api/state')).body.contacts[0].name,'Cliente teste');
 assert.equal((await app.call('/api/history?id='+encodeURIComponent(id))).body.recent[0].body,'Civic 2015');
 assert.equal((await app.call('/api/contact',{id,consent:true})).status,200);
 assert.equal((await app.call('/api/agenda',{contact:id,body:'Retorno teste',due:new Date(Date.now()+3600000).toISOString()})).status,200);
 let state=await app.call('/api/state');const aid=state.body.agenda[0].id;
 await app.call('/api/agenda/state',{id:aid,state:'approved'});
 assert.equal((await app.call('/api/state')).body.agenda[0].state,'approved');
 assert.equal((await app.call('/api/price',{cost:49,margin:50})).body.price,98);
 assert.equal((await app.call('/api/price',{cost:49,margin:100})).status,400);
 const raw=Buffer.from(JSON.stringify({id:123,name:'#123',financial_status:'paid',fulfillments:[{tracking_number:'TEST123',tracking_url:'https://example.test'}]}));
 const sig=createHmac('sha256',secret).update(raw).digest('base64');
 const h={'x-shopify-hmac-sha256':sig,'x-shopify-topic':'orders/paid','x-shopify-event-id':'event-1'};
 assert.equal((await app.call('/webhook/shopify',raw,{...h,'x-shopify-hmac-sha256':'errada'})).status,401);
 assert.equal((await app.call('/webhook/shopify',raw,h)).body.ok,true);
 assert.equal((await app.call('/webhook/shopify',raw,h)).body.duplicate,true);
 const audio=Buffer.alloc(364);audio.write('RIFF',0);audio.writeUInt32LE(356,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(16000,24);audio.writeUInt32LE(32000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(320,40);
 assert.equal((await app.call('/api/voice/upload',audio)).status,400);
 assert.equal((await app.call('/api/voice/upload',audio,{'x-voice-consent':'own-or-authorized'})).status,200);
 assert.equal((await app.call('/api/state')).body.voiceAuthorized,true);
 await app.call('/api/voice/remove',{});assert.equal((await app.call('/api/state')).body.voiceAuthorized,false);
 assert.equal((await app.call('/api/send',{contact:id,text:'não enviar'})).status,400);
 await app.stop(); app=await boot(dir);
 state=await app.call('/api/state');assert.equal(state.body.contacts[0].consent,1);assert.equal(state.body.orders[0].name,'#123');assert.equal(state.body.events.length,1);assert.equal((await app.call('/api/history?id='+encodeURIComponent(id))).body.recent[0].body,'Civic 2015');
 }finally{await app.stop();}
}));
test('Mercado Pago → Shopify: fluxo completo com provedores simulados e sem cobrança real',async()=>{
 const db=dbOpen(':memory:');paymentSchema(db);webhookSchema(db);contact(db,'test','Teste');
 const env={MP_TOKEN:'test-token',SHOPIFY_SHOP:'test.myshopify.com',SHOPIFY_TOKEN:'test',SHOPIFY_REGISTER_PAID:'on',OUTBOUND_WEBHOOK_URL:'https://example.test/webhook',OUTBOUND_WEBHOOK_SECRET:'test',OUTBOUND_WEBHOOK_EVENTS:'payment.confirmed'};
 let id,approved=false,mutations=0;const real=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{
  const u=String(url);let payload;
  if(u.includes('/checkout/preferences')){const b=JSON.parse(opts.body);id=b.external_reference;assert.equal(b.items[0].unit_price,149.9);payload={init_point:'https://www.mercadopago.com.br/checkout/test'};}
  else if(u.includes('/v1/payments/search'))payload={results:[{id:123,external_reference:id,status:approved?'approved':'pending',currency_id:'BRL',transaction_amount:149.9}]};
  else {const b=JSON.parse(opts.body);if(b.query.includes('mutation')){mutations++;assert.equal(b.variables.order.financialStatus,'PAID');payload={data:{orderCreate:{order:{id:'gid://shopify/Order/1'},userErrors:[]}}};}else payload={data:{orders:{nodes:[]}}};}
  return new Response(JSON.stringify(payload));
 };
 try{const payment=await createPayment(db,{contact:'test',title:'Capa',email:'teste@example.test',price:149.9},env);assert.equal(payment.id,id);assert.equal((await checkPayment(db,id,env)).state,'pending');approved=true;await Promise.all([checkPayment(db,id,env),checkPayment(db,id,env)]);assert.equal((await checkPayment(db,id,env)).state,'registered');assert.equal(mutations,1);assert.equal(db.prepare('SELECT count(*) n FROM deliveries').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM alerts').get().n,1);assert.equal(db.prepare('SELECT stage FROM contacts').get().stage,'ganho');}finally{globalThis.fetch=real;db.close();}
});
test('Limite de retorno ao mesmo contato em 24 horas',()=>{const db=dbOpen(':memory:');contact(db,'a');const now=Date.parse('2026-12-04T15:00:00Z');message(db,'msg','a','user','oi');db.prepare('UPDATE messages SET created=?').run(now-90000000);db.prepare("UPDATE contacts SET consent=1 WHERE id='a'").run();assert.equal(canFollowup(db,'a',now),true);db.prepare("INSERT INTO agenda VALUES('a1','a','retorno',?,'sent',?)").run(now-1000,now-1000);assert.equal(canFollowup(db,'a',now),false);db.close();});
test('Bibliotecas reais: Baileys importa e QR gera PNG válido',async()=>{const b=await import('@whiskeysockets/baileys');assert.equal(typeof b.default,'function');assert.equal(typeof b.useMultiFileAuthState,'function');const png=await QRCode.toBuffer('aruna-local-test');assert.equal(png.subarray(1,4).toString(),'PNG');});
test('FFmpeg real: conversão de mídia com motores de voz simulados',async t=>{try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{return t.skip('FFmpeg não instalado');}await temporary(async dir=>{
 const source=path.join(dir,'sample.ogg');execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=0.2','-c:a','libopus',source]);
 const sh=process.env.PREFIX?process.env.PREFIX+'/bin/sh':'/bin/sh';const whisper=path.join(dir,'whisper');await writeFile(whisper,'#!'+sh+'\nwhile [ "$1" != "-of" ]; do shift; done\nprintf "transcrição simulada" > "$2.txt"\n',{mode:0o700});
 assert.equal(await transcribe(source,{WHISPER_BIN:whisper,WHISPER_MODEL:'mock'}),'transcrição simulada');
 const tts=path.join(dir,'tts');await writeFile(tts,'#!'+sh+'\nffmpeg -loglevel error -f lavfi -i sine=frequency=440:duration=0.2 "$2"\n',{mode:0o700});
 const out=await synthesize('teste',path.join(dir,'send'),{TTS_COMMAND:tts});assert.equal((await readFile(out)).subarray(0,4).toString(),'OggS');
 });});
test('script do painel compila sem erro de sintaxe',async()=>{const html=await readFile(path.join(project,'panel.html'),'utf8');const js=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];assert.ok(js);assert.doesNotThrow(()=>new Function(js));});
test('HTTP real: busca web, fornecedor e modelos através de serviços locais de teste',async()=>temporary(async dir=>{
 const providers=http.createServer((req,res)=>{res.setHeader('content-type','application/json');const u=new URL(req.url,'http://localhost');let b;if(u.pathname==='/search')b={results:[{title:'Capa Honda',url:'https://example.test'}]};else if(u.pathname==='/supplier')b={products:[{title:'Capa teste',cost:49,freight:2,url:'https://example.test',reviewPhotos:[{url:'https://example.test/photo',authorized:true}]}]};else b={choices:[{message:{content:'Resposta de teste da IA'}}]};res.end(JSON.stringify(b));});
 await new Promise(r=>providers.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+providers.address().port;let app;
 try{app=await boot(dir,{LLM_URL:base+'/v1/chat/completions',SEARCH_URL:base,SUPPLIER_SEARCH_URL:base+'/supplier'});assert.equal((await app.call('/api/search',{query:'chave'})).body[0].title,'Capa Honda');const list=await app.call('/api/supplier',{query:'chave'});assert.equal(list.body[0].cost,49);assert.ok(list.body[0].reviewPhotos[0].photoId);assert.equal((await app.call('/api/ai/test',{text:'oi'})).body.reply,'Resposta de teste da IA');assert.equal((await app.call('/api/photo/send',{photoId:list.body[0].reviewPhotos[0].photoId,authorized:false,contact:'test'})).status,400);}finally{if(app)await app.stop();await new Promise(r=>providers.close(r));}
}));
