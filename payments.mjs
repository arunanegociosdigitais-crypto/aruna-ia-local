import {enqueueWebhook} from './webhooks.mjs';
import {randomUUID} from 'node:crypto';
import {jsonFetch,shopify,alert} from './core.mjs';
export function paymentSchema(db){db.exec(`CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,contact TEXT NOT NULL REFERENCES contacts(id),email TEXT NOT NULL,title TEXT NOT NULL,amount INTEGER NOT NULL,state TEXT NOT NULL,link TEXT,mp_id TEXT,shopify_id TEXT,created INTEGER NOT NULL)`);}
const headers=env=>{if(!env.MP_TOKEN)throw Error('Mercado Pago não configurado');return {'Authorization':'Bearer '+env.MP_TOKEN,'Content-Type':'application/json'};};
export function validatePayment(p,record){return p.status==='approved'&&p.external_reference===record.id&&p.currency_id==='BRL'&&Math.round(Number(p.transaction_amount)*100)===record.amount&&!!p.id;}
export async function createPayment(db,b,env=process.env){
 const title=String(b.title||'').trim().slice(0,200),email=String(b.email||'').trim(),amount=Math.round(Number(b.price)*100);
 if(!title||!/^[-.+\w]+@[-.\w]+\.\w+$/.test(email)||!Number.isSafeInteger(amount)||amount<100||amount>100000000||!db.prepare('SELECT id FROM contacts WHERE id=? AND optout=0').get(b.contact))throw Error('Verifique cliente, e-mail, produto e valor (mínimo R$1).');
 const id=randomUUID();
 db.prepare("INSERT INTO payments VALUES(?,?,?,?,?,'creating',NULL,NULL,NULL,?)").run(id,b.contact,email,title,amount,Date.now());
 try{
 const payload={items:[{id,title,quantity:1,currency_id:'BRL',unit_price:amount/100}],payer:{email},external_reference:id};
 if(env.MP_NOTIFICATION_URL){const u=new URL(env.MP_NOTIFICATION_URL);if(u.protocol!=='https:')throw Error('Callback deve ser HTTPS');payload.notification_url=u.href;}
 const j=await jsonFetch('https://api.mercadopago.com/checkout/preferences',{method:'POST',headers:{...headers(env),'X-Idempotency-Key':id},body:JSON.stringify(payload)});
 const u=new URL(j.init_point);if(u.protocol!=='https:'||!/(^|\.)mercadopago\.com(\.br)?$/.test(u.hostname))throw Error('Link de pagamento inválido');
 db.prepare("UPDATE payments SET state='pending',link=? WHERE id=?").run(u.href,id);return {id,link:u.href};
 }catch(e){db.prepare("UPDATE payments SET state='error' WHERE id=?").run(id);throw e;}
}
export async function checkPayment(db,id,env=process.env){
 const row=db.prepare('SELECT * FROM payments WHERE id=?').get(id);if(!row)throw Error('Pagamento não encontrado');if(!['pending','paid'].includes(row.state))return row;
 if(row.state==='pending'){
 const u=new URL('https://api.mercadopago.com/v1/payments/search');u.searchParams.set('external_reference',id);
 const j=await jsonFetch(u,{headers:headers(env)});const payment=(j.results||[]).find(p=>validatePayment(p,row));
 if(!payment)return row;
 const confirmed=db.prepare("UPDATE payments SET state='paid',mp_id=? WHERE id=? AND state='pending'").run(String(payment.id),id);
 if(confirmed.changes){
 db.prepare("UPDATE contacts SET stage='ganho',score=100,updated=? WHERE id=?").run(Date.now(),row.contact);
 enqueueWebhook(db,'payment.confirmed',{id:row.id,amount:row.amount/100},env);
 alert(db,'Pagamento','Pagamento confirmado: '+row.title+' — R$ '+(row.amount/100).toFixed(2));
 }
 }
 if(env.SHOPIFY_REGISTER_PAID==='on'){
 const claim=db.prepare("UPDATE payments SET state='registering' WHERE id=? AND state='paid'").run(id);if(!claim.changes)return db.prepare('SELECT * FROM payments WHERE id=?').get(id);
 try{
 const tag='aruna-'+id;
 const existing=await shopify('query($q:String!){orders(first:2,query:$q){nodes{id}}}',{q:'tag:'+tag},env);
 let sid=existing.orders.nodes[0]?.id;
 if(!sid){
 const r=await shopify('mutation($order:OrderCreateOrderInput!){orderCreate(order:$order){order{id} userErrors{field message}}}',{order:{email:row.email,currency:'BRL',financialStatus:'PAID',tags:[tag,'Aruna IA'],lineItems:[{title:row.title,quantity:1,priceSet:{shopMoney:{amount:(row.amount/100).toFixed(2),currencyCode:'BRL'}}}]}},env);
 if(r.orderCreate.userErrors.length||!r.orderCreate.order?.id)throw Error('Shopify: '+JSON.stringify(r.orderCreate.userErrors));sid=r.orderCreate.order.id;
 }
 db.prepare("UPDATE payments SET state='registered',shopify_id=? WHERE id=?").run(sid,id);
 }catch(e){db.prepare("UPDATE payments SET state='review' WHERE id=?").run(id);alert(db,'Pedido pago — revisão manual',e.message);}
 }
 return db.prepare('SELECT * FROM payments WHERE id=?').get(id);
}
