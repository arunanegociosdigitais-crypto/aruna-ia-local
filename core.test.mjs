import test from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';
import {dbOpen,contact,message,memory,computePrice,validHmac,canFollowup,setSetting,parseDecision,localAI} from './core.mjs';
test('precificação e margem sem arredondamento para baixo',()=>{assert.equal(computePrice({cost:49,margin:50}),98);assert.throws(()=>computePrice({cost:49,margin:90,fee:10}));});
test('memória separada por contato, deduplicação e recuperação',()=>{const db=dbOpen(':memory:');contact(db,'a','Ana');contact(db,'b','Bia');assert.equal(message(db,'a1','a','user','Civic 2015'),true);assert.equal(message(db,'a1','a','user','duplicado'),false);message(db,'b1','b','user','privado');assert.equal(memory(db,'a','Civic').older[0].body,'Civic 2015');assert.equal(memory(db,'a').recent.length,1);db.close();});
test('webhook rejeita assinatura inválida',()=>{const b=Buffer.from('{"id":1}');const key='secret';assert(validHmac(b,key,createHmac('sha256',key).update(b).digest('base64')));assert.equal(validHmac(b,key,'wrong'),false);});
test('agenda respeita opt-out, consentimento, horário e 24h',()=>{const db=dbOpen(':memory:');const now=Date.parse('2026-12-04T15:00:00Z');contact(db,'a');message(db,'1','a','user','oi');db.prepare('UPDATE messages SET created=?').run(now-90000000);assert.equal(canFollowup(db,'a',now),false);db.prepare("UPDATE contacts SET consent=1 WHERE id='a'").run();assert.equal(canFollowup(db,'a',now),true);db.prepare("UPDATE contacts SET optout=1 WHERE id='a'").run();assert.equal(canFollowup(db,'a',now),false);});
test('decisão limitada e modelo remoto proibido',async()=>{assert.equal(parseDecision('{"intent":"catalog","score":200,"stage":"negociação"}').score,100);assert.equal(parseDecision('invalid').intent,'support');await assert.rejects(localAI([],{LLM_URL:'https://example.com/v1/chat/completions'}));});
import http from 'node:http';
import {catalog,orderLookup,supplierSearch,webSearch} from './core.mjs';
test('adaptadores Shopify usam dados retornados e protegem pedidos por email',async()=>{
 const original=globalThis.fetch;let seen=[];
 globalThis.fetch=async(url,opts)=>{const b=JSON.parse(opts.body);seen.push(b);assert.equal(opts.headers['X-Shopify-Access-Token'],'test');return new Response(JSON.stringify({data:b.query.includes('products(')?{products:{nodes:[{title:'Capa de chave'}]}}:{orders:{nodes:[{name:'#110',email:'cliente@example.test',displayFulfillmentStatus:'FULFILLED',fulfillments:[{trackingInfo:[{number:'REAL-TEST'}]}]}]}}}));};
 try{const env={SHOPIFY_SHOP:'aruna-test.myshopify.com',SHOPIFY_TOKEN:'test'};assert.equal((await catalog('Civic',env))[0].title,'Capa de chave');assert.equal(await orderLookup('110','outro@example.test',env),null);assert.equal((await orderLookup('110','cliente@example.test',env)).fulfillments[0].trackingInfo[0].number,'REAL-TEST');assert.equal(seen.length,3);}finally{globalThis.fetch=original;}
});
test('integração com IA e pesquisa usa respostas de um serviço local de teste',async()=>{
 const s=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url.startsWith('/search'))res.end(JSON.stringify({results:[{title:'Resultado',url:'https://example.test'}]}));else if(req.url.startsWith('/supplier'))res.end(JSON.stringify({products:[{title:'Capa',cost:49,reviewPhotos:[{url:'publica',authorized:true},{url:'sem-permissao',authorized:false}]}]}));else res.end(JSON.stringify({choices:[{message:{content:'Resposta local'}}]}));});
 await new Promise(r=>s.listen(0,'127.0.0.1',r));let base='http://127.0.0.1:'+s.address().port;
 try{assert.equal(await localAI([],{LLM_URL:base+'/v1/chat/completions'}),'Resposta local');assert.equal((await webSearch('Civic',{SEARCH_URL:base}))[0].title,'Resultado');assert.equal((await supplierSearch('Civic',{SUPPLIER_SEARCH_URL:base+'/supplier'}))[0].reviewPhotos.length,1);}finally{await new Promise(r=>s.close(r));}
});

import {paymentSchema,validatePayment,createPayment,checkPayment} from './payments.mjs';
test('pagamento exige confirmação real do valor, moeda e referência',()=>{
 const r={id:'order-1',amount:14990};const p={status:'approved',external_reference:'order-1',currency_id:'BRL',transaction_amount:149.9,id:123};
 assert.equal(validatePayment(p,r),true);
 for(const v of [{status:'pending'},{external_reference:'outro'},{currency_id:'USD'},{transaction_amount:1}])assert.equal(validatePayment({...p,...v},r),false);
});
import {webhookSchema,enqueueWebhook,dispatchWebhooks} from './webhooks.mjs';
test('webhook de saída fila persistente, assinatura e retentativa',async()=>{
 const db=dbOpen(':memory:');webhookSchema(db);
 const env={OUTBOUND_WEBHOOK_URL:'https://example.com/receive',OUTBOUND_WEBHOOK_SECRET:'test-secret',OUTBOUND_WEBHOOK_EVENTS:'integration.test'};
 enqueueWebhook(db,'whatsapp.received',{private:'ignored'},env);
 enqueueWebhook(db,'integration.test',{test:true},env);
 const old=globalThis.fetch;
 try{
 globalThis.fetch=async(u,o)=>{assert.equal(o.headers['x-aruna-signature'],createHmac('sha256','test-secret').update(o.body).digest('hex'));return {ok:true}};
 await dispatchWebhooks(db,env);
 assert.equal(db.prepare('SELECT count(*) n FROM deliveries').get().n,1);
 assert.equal(db.prepare('SELECT state FROM deliveries').get().state,'sent');
 }finally{globalThis.fetch=old;db.close();}
});
