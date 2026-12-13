import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {readCustomerAcknowledgement} from '../src/customer-acknowledgement.js';
import worker from '../src/worker.js';

const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');

test('only the verified customer can deliberately confirm satisfaction after their completed visit',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 function stmt(text,args=[]){
  const q=sql.prepare(text);
  return {bind:(...params)=>stmt(text,params),first:()=>q.get(...args),
   all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{const results=entries.map(e=>e.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 function seed(i,email,finalStatus){
  const slot=crypto.randomUUID(),id=crypto.randomUUID();
  sql.prepare("INSERT INTO slots(id,start_at,end_at,status,created_at) VALUES(?,?,?,'open','2026')").run(slot,'2020-12-2'+i+'T10:00','2020-12-2'+i+'T10:30');
  sql.prepare("INSERT INTO bookings(id,slot_id,status,service,name,phone,city,address,created_at,email) VALUES(?,?,'confirmed','home','Тест','0000000000','Kitee','Тест','2020',?)").run(id,slot,email);
  sql.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'confirmed','home',0)").run(id);
  if(finalStatus)sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,?)").run(id,finalStatus);
  return id;
 }
 const complete=seed(1,'client@example.test','completed'),pendingVisit=seed(2,'client@example.test',null);
 const other=seed(3,'someone@example.test','completed'),cancelled=seed(4,'client@example.test','cancelled');
 const env={DB:db,SESSION_SECRET:'test-visit-ack-secret'.repeat(4),ADMIN_PASSWORD:'test-only-password',OWNER_EMAIL:'santa@example.test',RESEND_API_KEY:'synthetic',FROM_EMAIL:'santa@example.test'};
 const origin='https://calendar.test';
 async function req(path,body,cookie='',requestOrigin=origin){
  const pending=[];
  const response=await worker.fetch(new Request(origin+'/api/'+path,{method:body===undefined?'GET':'POST',
   headers:{Origin:requestOrigin,Cookie:cookie,'CF-Connecting-IP':'192.0.2.1'},
   body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil:job=>pending.push(job)});
  await Promise.all(pending);return response;
 }
 const endpoint='customer/acknowledge-visit',mail=[];const previous=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');mail.push(JSON.parse(options.body));return Response.json({id:'synthetic'});
 };
 try{
  assert.equal((await req(endpoint,{id:complete,acknowledged:true})).status,401);
  assert.equal(await readCustomerAcknowledgement(db,complete),null);
  const admin=(await req('admin/login',{password:env.ADMIN_PASSWORD})).headers.get('Set-Cookie').split(';')[0];
  assert.equal((await req(endpoint,{id:complete,acknowledged:true},admin)).status,401);
  assert.equal((await req('customer/request-link',{email:'client@example.test'})).status,200);
  assert.equal(mail.length,1);const token=mail[0].text.match(/\/my-orders#([a-f0-9]{64})/)?.[1];assert.ok(token);
  const successful=await req('customer/redeem',{token});assert.equal(successful.status,200);
  const client=successful.headers.get('Set-Cookie').split(';')[0];
  const order=async id=>(await (await req('customer/order?id='+id,undefined,client)).json()).order;
  assert.equal((await order(complete)).visit_acknowledgement,null);
  assert.equal((await order(pendingVisit)).visit_acknowledgement,null);
  assert.equal((await req(endpoint,{id:complete,acknowledged:false},client)).status,400);
  assert.equal((await req(endpoint,{id:complete,acknowledged:'true'},client)).status,400);
  assert.equal((await req(endpoint,{id:complete,acknowledged:true},client,'https://other.example.test')).status,403);
  for(const id of [pendingVisit,other,cancelled]){
   assert.equal((await req(endpoint,{id,acknowledged:true},client)).status,404);
   assert.equal(await readCustomerAcknowledgement(db,id),null);
  }
  assert.throws(()=>sql.prepare('INSERT INTO customer_visit_acknowledgements(booking_id,confirmed_at) VALUES(?,?)').run(pendingVisit,'2026-12-03'),/visit not completed/);
  const result=await req(endpoint,{id:complete,acknowledged:true},client);
  assert.equal(result.status,200);
  const {visit_acknowledgement:saved}=await result.json();
  assert.match(saved.confirmed_at,/^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(await readCustomerAcknowledgement(db,complete),saved);
  assert.deepEqual((await order(complete)).visit_acknowledgement,saved);
  const replay=await req(endpoint,{id:complete,acknowledged:true,confirmed_at:'1900-01-01'},client);
  assert.deepEqual((await replay.json()).visit_acknowledgement,saved);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM customer_visit_acknowledgements').get().n,1);
  assert.throws(()=>sql.prepare('UPDATE customer_visit_acknowledgements SET confirmed_at=? WHERE booking_id=?').run('1990-01-01',complete),/immutable/);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM invoices').get().n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM prepayment_requests').get().n,0);
  assert.equal(mail.length,1);
 }finally{globalThis.fetch=previous;}
});

test('portal only offers the optional non-waiver confirmation after completion and requires a click',async()=>{
 const html=readFileSync(new URL('../docs/my-orders.html',import.meta.url),'utf8');
 const browser=readFileSync(new URL('../docs/my-orders.js',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders',runScripts:'outside-only'});
 const d=dom.window.document;
 const id=crypto.randomUUID(),order={id,status:'confirmed',service:'Дед Мороз',start_at:'2020-12-30T18:30',requested_start:'2020-12-30T18:30',notes:[],visit_acknowledgement:null};
 const posted=[];
 dom.window.fetch=async(path,options)=>{
  if(path.endsWith('/acknowledge-visit')){
   posted.push(JSON.parse(options.body));
   order.visit_acknowledgement={confirmed_at:'2020-12-30T17:00:00.000Z'};
   return Response.json({visit_acknowledgement:order.visit_acknowledgement});
  }
  if(path.endsWith('/order-price?id='+id))return Response.json({});
  return Response.json(path.includes('/orders?page=')?{orders:[order],page:1,hasMore:false}:{order});
 };
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  dom.window.eval(browser);await tick();
  d.querySelector('#orders button').click();await tick();
  assert.equal(d.getElementById('visitAckPanel').hidden,true);
  order.final_status='completed';
  d.getElementById('back').click();await tick();
  d.querySelector('#orders button').click();await tick();
  assert.equal(d.getElementById('visitAckPanel').hidden,false);
  assert.match(d.getElementById('visitAckHelp').textContent,/добровольно.*не подтверждает оплату.*не лишает.*права.*претензией/);
  assert.equal(posted.length,0);
  d.getElementById('visitAckConfirm').click();await tick();
  assert.deepEqual(posted,[{id,acknowledged:true}]);
  assert.equal(d.getElementById('visitAckConfirm').hidden,true);
  assert.match(d.getElementById('visitAckStatus').textContent,/Вы подтвердили, что визитом довольны/);
 }finally{dom.window.close();}
});
