import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {receiveMail} from '../src/inbound-mail.js';
import worker from '../src/worker.js';

const secret=Buffer.from('test-secret-for-synthetic-webhook');
const email_id='01234567-aaaa-bbbb-cccc-aabbccddeeff';
const address='dedmoroz@pakkasukko.velardream.com';
function request(to=[address],{tampered=false,old=false}={}){
 const body=JSON.stringify({type:'email.received',data:{email_id,to}});
 const id='msg_test',ts=String(Math.floor(Date.now()/1000)-(old?600:0));
 const sig=createHmac('sha256',secret).update(id+'.'+ts+'.'+body).digest('base64');
 return new Request('https://calendar.test/api/mail/resend-inbound',{method:'POST',
  headers:{'svix-id':id,'svix-timestamp':ts,'svix-signature':'v1,'+sig},body:tampered?body+' ':body});
}
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 const prepare=(sql,params=[])=>({bind:(...args)=>prepare(sql,args),
  first:()=>db.prepare(sql).get(...params),run:()=>db.prepare(sql).run(...params)});
 const env={RESEND_INBOUND_API_KEY:'fake',RESEND_INBOUND_WEBHOOK_SECRET:'whsec_'+secret.toString('base64'),
  DB:{prepare,batch(batch){db.exec('BEGIN');try{for(const sql of batch)sql.run();db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}}}};
 return {db,env};
}
const reply=value=>Response.json(value);
const fail=(error,status)=>Response.json({error},{status});
test('signed email appears once as unread; an HTML-only letter is stored as plain text',async()=>{
 const {env,db}=fixture();
 let called=0;
 const provider=async(url,options)=>{
  called++;assert.equal(url,'https://api.resend.com/emails/receiving/'+email_id);
  assert.equal(options.headers.Authorization,'Bearer fake');
  assert.equal(options.headers['User-Agent'],'Pakkasukko/1.0');
  assert.equal(options.redirect,'manual');
  return Response.json({id:email_id,to:[address],from:'Example <parent@example.test>',subject:'Привет',
   html:'<p>Письмо <em>Деду Морозу</em></p><img src="https://example.test/track">',created_at:'2026-12-13T10:00:00Z'});
 };
 const run=()=>receiveMail(request(),env,reply,fail,provider);
 assert.equal((await run()).status,200);
 assert.equal((await run()).status,200);
 const all=db.prepare('SELECT * FROM messages').all();
 assert.equal(all.length,1);assert.equal(called,1);
 assert.equal(all[0].status,'unread');assert.equal(all[0].contact,'Example <parent@example.test>');
 assert.equal(db.prepare('SELECT subject FROM mailbox_meta').get().subject,'Привет');
 assert.match(all[0].message,/Письмо Деду Морозу/);
 assert.doesNotMatch(all[0].message,/<|track/);
 db.exec('DELETE FROM messages');
 await run();assert.equal(db.prepare('SELECT * FROM messages').all().length,0);
});
test('only signed current email to the dedicated address reaches Resend',async()=>{
 const {env}=fixture();
 const deny=()=>{throw new Error('unexpected network call');};
 for(const options of [{tampered:true},{old:true}])assert.equal((await receiveMail(request([address],options),env,reply,fail,deny)).status,401);
 assert.equal((await receiveMail(request(['other@example.test']),env,reply,fail,deny)).status,200);
 assert.equal((await worker.fetch(request([address],{tampered:true}),env,{})).status,401);
 assert.equal((await worker.fetch(request(),{},{})).status,503);
});
test('provider failures or mismatching recipients do not show as saved',async()=>{
 const {env,db}=fixture();
 assert.equal((await receiveMail(request(),env,reply,fail,()=>new Response('',{status:503}))).status,502);
 assert.equal((await receiveMail(request(),env,reply,fail,()=>Response.json({id:email_id,to:['other@example.test']}))).status,400);
 assert.equal(db.prepare('SELECT * FROM messages').all().length,0);
});
