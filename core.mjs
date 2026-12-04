import {DatabaseSync} from 'node:sqlite';
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
const run=promisify(execFile);
export const stages=['entrada','qualificação','diagnóstico','proposta','negociação','ganho','perdido','pós-venda'];
export function dbOpen(path='data/aruna.sqlite'){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS contacts(id TEXT PRIMARY KEY,name TEXT NOT NULL DEFAULT '',stage TEXT NOT NULL DEFAULT 'entrada',score INTEGER DEFAULT 0,consent INTEGER DEFAULT 0,optout INTEGER DEFAULT 0,notes TEXT DEFAULT '',updated INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,contact TEXT REFERENCES contacts(id),role TEXT,body TEXT,created INTEGER);
 CREATE INDEX IF NOT EXISTS messages_contact_time ON messages(contact,created);
 CREATE TABLE IF NOT EXISTS agenda(id TEXT PRIMARY KEY,contact TEXT REFERENCES contacts(id),body TEXT,due INTEGER,state TEXT DEFAULT 'pending',created INTEGER);
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,source TEXT,body TEXT,created INTEGER);
 CREATE TABLE IF NOT EXISTS alerts(id TEXT PRIMARY KEY,kind TEXT,body TEXT,created INTEGER,read INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,name TEXT,status TEXT,tracking TEXT,updated INTEGER);
 CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY,contact TEXT REFERENCES contacts(id),text TEXT,state TEXT,created INTEGER);
 `);
 return db;
}
export function settings(db,key,defaultValue=''){return db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value??defaultValue;}
export function setSetting(db,k,v){db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k,String(v));}
export function contact(db,id,name=''){db.prepare('INSERT INTO contacts(id,name,updated) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=CASE WHEN excluded.name!=\'\' THEN excluded.name ELSE contacts.name END,updated=excluded.updated').run(id,name,Date.now());return db.prepare('SELECT * FROM contacts WHERE id=?').get(id);}
export function message(db,id,who,role,body){return db.prepare('INSERT OR IGNORE INTO messages VALUES(?,?,?,?,?)').run(id,who,role,String(body).slice(0,16000),Date.now()).changes>0;}
export function memory(db,who,query=''){
 const recent=db.prepare('SELECT role,body,created FROM messages WHERE contact=? ORDER BY created DESC LIMIT 50').all(who).reverse();
 const words=query.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)?.slice(0,6)||[];
 const older=words.length?db.prepare('SELECT role,body,created FROM messages WHERE contact=? AND ('+words.map(()=> 'lower(body) LIKE ?').join(' OR ')+') ORDER BY created DESC LIMIT 12').all(who,...words.map(x=>'%'+x+'%')):[];
 return {recent,older,profile:db.prepare('SELECT * FROM contacts WHERE id=?').get(who)};
}
export function alert(db,kind,body){db.prepare('INSERT INTO alerts VALUES(?,?,?,?,0)').run(randomUUID(),kind,String(body).slice(0,1000),Date.now());}
export function computePrice({cost,freight=0,expenses=0,margin=40,fee=0}){
 const nums=[cost,freight,expenses,margin,fee].map(Number);
 if(nums.some(x=>!Number.isFinite(x)||x<0)||nums[3]+nums[4]>=100)throw Error('Custos/margens inválidos');
 const [c,f,e,m,p]=nums;return Math.ceil((c+f+e)/(1-(m+p)/100)*100)/100;
}
export function validHmac(body,secret,signature){if(!secret||!signature)return false;const expected=Buffer.from(createHmac('sha256',secret).update(body).digest('base64')), actual=Buffer.from(signature);return expected.length===actual.length&&timingSafeEqual(expected,actual);}
export function localHour(now=new Date()){return Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(now));}
export function canFollowup(db,id,now=Date.now()){
 const c=db.prepare('SELECT * FROM contacts WHERE id=?').get(id);if(!c||!c.consent||c.optout||['ganho','perdido'].includes(c.stage))return false;
 const h=localHour(new Date(now));if(h<Number(settings(db,'hour_start','6'))||h>=Number(settings(db,'hour_end','20')))return false;
 const last=db.prepare("SELECT max(created) AS last FROM messages WHERE contact=? AND role='user'").get(id).last;
 if(!last||now-last<86400000)return false;
 const since=now-86400000;if(db.prepare("SELECT id FROM agenda WHERE contact=? AND state='sent' AND created>=?").get(id,since))return false;return db.prepare("SELECT count(DISTINCT contact) AS n FROM agenda WHERE state='sent' AND created>=?").get(since).n<10;
}
export async function jsonFetch(url,opts={}){const r=await fetch(url,{...opts,signal:AbortSignal.timeout(opts.timeout||30000)});if(!r.ok)throw Error('Serviço retornou HTTP '+r.status);return r.json();}
export async function shopify(query,variables={},env=process.env){
 if(!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(env.SHOPIFY_SHOP||'')||!env.SHOPIFY_TOKEN)throw Error('Shopify não configurada');
 const version=env.SHOPIFY_API_VERSION||'2026-10';if(!/^20\d\d-\d\d$/.test(version))throw Error('Versão Shopify inválida');
 const data=await jsonFetch('https://'+env.SHOPIFY_SHOP+'/admin/api/'+version+'/graphql.json',{method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Access-Token':env.SHOPIFY_TOKEN},body:JSON.stringify({query,variables})});if(data.errors?.length)throw Error('Shopify GraphQL: '+data.errors.map(e=>e.message).join('; '));return data.data;
}
export async function catalog(q,env=process.env){const s=String(q).replace(/[^\p{L}\p{N}\s-]/gu,' ').trim().slice(0,120);if(!s)throw Error('Termo obrigatório');return (await shopify('query($q:String!){products(first:8,query:$q){nodes{title handle onlineStoreUrl description featuredImage{url} variants(first:10){nodes{title price availableForSale}}}}}',{q:s},env)).products.nodes;}
export async function orderLookup(number,email,env=process.env){if(!/^#?\d{1,12}$/.test(number)||!/^[-.+\w]+@[-.\w]+\.\w+$/.test(email))throw Error('Número e email de compra necessários');const n=number.replace('#',''); const data=await shopify('query($q:String!){orders(first:10,query:$q){nodes{name email displayFinancialStatus displayFulfillmentStatus fulfillments{status trackingInfo{company number url}}}}}',{q:'name:#'+n},env);const order=data.orders.nodes.find(o=>o.name.replace('#','')===n&&o.email?.toLowerCase()===email.toLowerCase());if(!order)return null;const {email:_email,...safe}=order;return safe;}
export async function webSearch(q,env=process.env){if(!env.SEARCH_URL){if(!env.SEARCH_COMMAND)throw Error('Instale a busca local');return JSON.parse((await run(env.SEARCH_COMMAND,['web',String(q).slice(0,200)],{timeout:90000})).stdout);}const u=new URL('/search',env.SEARCH_URL);u.searchParams.set('q',String(q).slice(0,200));u.searchParams.set('format','json');const j=await jsonFetch(u);return (j.results||[]).slice(0,6).map(({title,url,content})=>({title,url,content:String(content||'').slice(0,600)}));}
export async function supplierSearch(q,env=process.env){if(!env.SUPPLIER_SEARCH_URL){if(!env.SEARCH_COMMAND)throw Error('Instale pesquisa local ou configure fornecedor autorizado');return JSON.parse((await run(env.SEARCH_COMMAND,['supplier',String(q).slice(0,180)],{timeout:120000,maxBuffer:1024*1024})).stdout);}const u=new URL(env.SUPPLIER_SEARCH_URL);u.searchParams.set('q',String(q).slice(0,180));const j=await jsonFetch(u,{headers:env.SUPPLIER_TOKEN?{'Authorization':'Bearer '+env.SUPPLIER_TOKEN}:{}});if(!Array.isArray(j.products))throw Error('Resposta inválida do fornecedor');return j.products.slice(0,5).map(p=>({title:String(p.title),url:p.url,cost:p.cost,freight:p.freight,availability:p.availability,variants:p.variants,ratings:p.ratings,reviewPhotos:p.reviewPhotos?.filter(x=>x.authorized===true).slice(0,4)}));}
export async function localAI(messages,env=process.env){
 const url=new URL(env.LLM_URL||'http://127.0.0.1:8080/v1/chat/completions');if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Somente IA em loopback permitida');
 const j=await jsonFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',body:JSON.stringify({model:env.LLM_MODEL||'local',messages,temperature:0.2,max_tokens:600}),timeout:180000});
 if(!j.choices?.[0]?.message?.content)throw Error('Modelo não devolveu resposta');return j.choices[0].message.content;
}
export function parseDecision(s){try{const v=JSON.parse(s.trim().replace(/^\x60\x60\x60(?:json)?\s*/,'').replace(/\x60\x60\x60$/,'').trim());return {intent:['catalog','external','tracking','support'].includes(v.intent)?v.intent:'support',query:String(v.query||'').slice(0,200),stage:stages.includes(v.stage)?v.stage:'entrada',score:Math.min(100,Math.max(0,Number(v.score)||0))};}catch{return {intent:'support',query:'',stage:'entrada',score:0};}}
export async function transcribe(path,env=process.env){if(!env.WHISPER_BIN||!env.WHISPER_MODEL)throw Error('Whisper local não configurado');const wav=path+'.wav', out=path+'.transcript';try{await run('ffmpeg',['-y','-i',path,'-ar','16000','-ac','1','-c:a','pcm_s16le',wav],{timeout:60000});await run(env.WHISPER_BIN,['-m',env.WHISPER_MODEL,'-f',wav,'-l','pt','-otxt','-of',out],{timeout:240000,maxBuffer:1024*1024});return (await fs.readFile(out+'.txt','utf8')).trim();}finally{await Promise.allSettled([fs.unlink(wav),fs.unlink(out+'.txt')]);}}
export async function synthesize(text,path,env=process.env){if(!env.TTS_COMMAND)throw Error('TTS local não configurado');await run(env.TTS_COMMAND,[text.slice(0,1000),path+'.wav'],{timeout:240000});await run('ffmpeg',['-y','-i',path+'.wav','-c:a','libopus','-b:a','32k',path+'.ogg'],{timeout:60000});return path+'.ogg';}
