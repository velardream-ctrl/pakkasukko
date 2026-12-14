import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import worker from './src/worker.js';

const origin='https://pakkasukko.example.test';
const id='bb2185d3-ee61-456d-bc62-8f4520161e58';
const now='2026-12-30T10:00:00.000Z';
const secret='local-test-secret-only-not-for-deploy';
function fixture(t,status='confirmed'){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 db.prepare('INSERT INTO slots(id,start_at,end_at,created_at) VALUES(?,?,?,?)').run('slot_demo','2026-12-30T18:00','2026-12-30T18:30',now);
 db.prepare('INSERT INTO bookings(id,slot_id,service,name,phone,email,city,address,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(id,'slot_demo','home','Demo','+358401234567','demo@example.test','Kitee','Test 1',status,now);
 const deadline=Date.now()+3600000;
 db.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'verify','Demo',?)").run(id,deadline);
 function prepare(sql){
  return {bind(...args){const s=db.prepare(sql);return {first:async()=>s.get(...args)??null,run:async()=>({meta:{changes:s.run(...args).changes}})};}};
 }
 const env={SESSION_SECRET:secret,RESEND_API_KEY:'mock-only',FROM_EMAIL:'santa@example.test',DB:{prepare, batch:async statements=>Promise.all(statements.map(s=>s.run()))}};
 const token=id+'.'+deadline+'.'+createHmac('sha256',secret).update('booking-confirm/'+id+'.'+deadline).digest('hex');
 async function confirm(){
  const tasks=[];
  const request=new Request(origin+'/api/confirm-request',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({token})});
  const response=await worker.fetch(request,env,{waitUntil:p=>tasks.push(p)});
  await Promise.all(tasks);
  return response.status;
 }
 const statusNow=()=>db.prepare('SELECT status FROM bookings WHERE id=?').get(id).status;
 return {db,confirm,statusNow};
}

test('customer confirms email after owner approval; mail failure can be retried without duplicate outstanding links',async t=>{
 const f=fixture(t);
 let deliveries=0;
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  assert.equal(String(input),'https://api.resend.com/emails');
  assert.deepEqual(JSON.parse(init.body).to,['demo@example.test']);
  deliveries++;
  return new Response(deliveries===1?'{}':'{"id":"mock"}',{status:deliveries===1?503:200});
 });
 assert.equal(await f.confirm(),200);
 assert.equal(f.statusNow(),'confirmed');
 assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM booking_receipt_mail WHERE stage='confirmed'").get().n,1);
 assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM portal_login_links').get().n,0);
 assert.equal(await f.confirm(),200);
 assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM portal_login_links').get().n,1);
 assert.equal(await f.confirm(),200);
 assert.equal(deliveries,2);
});
test('a pending booking can still verify email without accepting its visit',async t=>{
 const f=fixture(t,'pending');
 t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:200}));
 assert.equal(await f.confirm(),200);
 assert.equal(f.statusNow(),'pending');
});
test('a declined booking stays inactive when the customer uses its confirmation email',async t=>{
 const f=fixture(t,'declined');
 const mail=t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:200}));
 assert.equal(await f.confirm(),409);
 assert.equal(mail.mock.callCount(),0);
});
