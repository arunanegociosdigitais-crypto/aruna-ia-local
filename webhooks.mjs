import {randomUUID,createHmac} from 'node:crypto';
export function webhookSchema(db){db.exec(`CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,event TEXT NOT NULL,payload TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL,next INTEGER NOT NULL,last_error TEXT NOT NULL)`);}
export const eventsAllowed=['whatsapp.received','shopify.event','payment.confirmed','integration.test'];
export function enqueueWebhook(db,event,payload,env=process.env){
 if(!env.OUTBOUND_WEBHOOK_URL||!env.OUTBOUND_WEBHOOK_SECRET||!eventsAllowed.includes(event))return;
 const allowed=(env.OUTBOUND_WEBHOOK_EVENTS||'shopify.event,payment.confirmed,integration.test').split(',');
 if(!allowed.includes(event))return;
 const id=randomUUID();db.prepare("INSERT INTO deliveries VALUES(?,?,?,'pending',0,?,'')").run(id,event,JSON.stringify({id,event,time:new Date().toISOString(),data:payload}),Date.now());
}
export async function dispatchWebhooks(db,env=process.env){
 if(!env.OUTBOUND_WEBHOOK_URL||!env.OUTBOUND_WEBHOOK_SECRET)return;
 const u=new URL(env.OUTBOUND_WEBHOOK_URL);if(u.protocol!=='https:'||u.username||u.password)throw Error('Webhook de saída deve usar HTTPS');
 for(const row of db.prepare("SELECT * FROM deliveries WHERE state='pending' AND next<=? ORDER BY next LIMIT 10").all(Date.now())){
  try{
   const signature=createHmac('sha256',env.OUTBOUND_WEBHOOK_SECRET).update(row.payload).digest('hex');
   const res=await fetch(u,{method:'POST',headers:{'content-type':'application/json','x-aruna-signature':signature,'x-aruna-event-id':row.id},body:row.payload,redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!res.ok)throw Error('HTTP '+res.status);
   db.prepare("UPDATE deliveries SET state='sent',attempts=attempts+1,last_error='' WHERE id=?").run(row.id);
  }catch(e){const n=row.attempts+1;db.prepare("UPDATE deliveries SET state=?,attempts=?,next=?,last_error=? WHERE id=?").run(n>=5?'error':'pending',n,Date.now()+30000*2**n,String(e.message).slice(0,250),row.id);}
 }
}
