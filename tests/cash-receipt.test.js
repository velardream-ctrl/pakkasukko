import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync} from 'node:fs';
import {PDFDocument} from 'pdf-lib';
import {JSDOM} from 'jsdom';
import {appendCashReceipt} from '../docs/cash-receipt-admin.js';
import worker from '../src/worker.js';
const exampleEmail='cash-test@example.test';
const origin='https://calendar.test';
const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
const testAssets={async fetch(req){
 const path=new URL(req.url).pathname;
 if(!['/assets/invoice/font.ttf','/assets/pakkasukko-medallion.png'].includes(path))return new Response('',{status:404});
 return new Response(readFileSync(new URL('../docs'+path,import.meta.url)));
}};
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 function stmt(text,args=[]){
  const q=sql.prepare(text);
  return {bind:(...params)=>stmt(text,params),first:()=>q.get(...args),
   all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{const results=entries.map(e=>e.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const seed=({email=exampleEmail,minute,completed=true,price=12984,day='2025-12-30'})=>{
  const slot=crypto.randomUUID(),id=crypto.randomUUID(),time=day+'T18:'+minute;
  sql.prepare("INSERT INTO slots(id,start_at,end_at,created_at,status) VALUES(?,?,?,?,'open')").run(slot,time,day+'T18:'+String(Number(minute)+8).padStart(2,'0'),time);
  sql.prepare('INSERT INTO bookings(id,slot_id,service,name,phone,email,city,address,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(id,slot,'home','Тест','0000000000',email,'Kitee','Testikatu 1','confirmed',time);
  if(completed)sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'completed')").run(id);
  sql.prepare('INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,?)').run(id,JSON.stringify({base:price,total:price,travel:0,remote:false,mode:'car'}),'Тест');
  sql.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'confirmed','home',0)").run(id);
  return id;
 };
 const env={DB:db,ASSETS:testAssets,SESSION_SECRET:'test-portal-secret'.repeat(4),ADMIN_PASSWORD:'test-only-password',OWNER_EMAIL:'santa@example.test',RESEND_API_KEY:'synthetic',FROM_EMAIL:'santa@example.test'};
 async function req(path,body,cookie=''){
  const pending=[];
  const response=await worker.fetch(new Request(origin+'/api/'+path,{method:body===undefined?'GET':'POST',
   headers:{Origin:origin,Cookie:cookie,'CF-Connecting-IP':'192.0.2.1','Content-Type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil:job=>pending.push(job)});
  await Promise.all(pending);return response;
 }
 return {seed,req,env,sql};
}
const cookie=r=>r.headers.get('Set-Cookie')?.split(';')[0];

test('verified customer can download paid cash receipt without an acknowledgement, protected and corrected without rewriting',async()=>{
 const {seed,req,env,sql}=fixture();
 const owned=seed({minute:'00'}),uncompleted=seed({minute:'10',completed:false}),other=seed({minute:'20',email:'other@example.test'});
 const admin=cookie(await req('admin/login',{password:env.ADMIN_PASSWORD}));
 const endpoint='admin/bookings/cash-receipt';
 const body={id:owned,replaces:null,address:'Testikatu 1, Kitee',serviceFi:'Joulupukin kotikäynti',serviceRu:'Дед Мороз и Снегурочка',paidOn:'2025-12-30',acknowledgedCash:true,expected_cash_cents:12984};
 const pdf='customer/cash-receipt/pdf?id='+owned;
 assert.equal((await req(endpoint+'?id='+owned)).status,401);
 assert.equal((await req(pdf)).status,401);
 assert.equal((await req(endpoint,body,admin)).status,409); // required verified business profile
 sql.prepare("INSERT INTO booking_settings(key,value) VALUES('billing_profile',?)").run(JSON.stringify({
  name:'Test Business',businessId:'1234567-8',address:'Test Business Address',vatRate:'0',vatNote:'Test tax status',iban:'DO NOT EXPOSE'
 }));
 assert.equal((await req(endpoint,{...body,id:uncompleted},admin)).status,409);
 assert.equal((await req(endpoint,{...body,acknowledgedCash:false},admin)).status,400);
 assert.equal((await req(endpoint,{...body,expected_cash_cents:12800},admin)).status,409);
 assert.equal((await req(endpoint,{...body,paidOn:'2025-12-32'},admin)).status,400);
 const added=await req(endpoint,body,admin);assert.equal(added.status,201);
 const receipt=(await added.json()).receipt;assert.match(receipt.label,/PK-K-\d+/);
 assert.equal((await req(endpoint,body,admin)).status,409);
 const first=sql.prepare('SELECT * FROM cash_receipts').get();
 assert.equal(first.cash_cents,12984);
 assert.equal(JSON.parse(first.document).seller.iban,undefined);
 assert.throws(()=>sql.exec("UPDATE cash_receipts SET cash_cents=5"),/immutable/);
 assert.equal((await req('admin/billing/preview?id='+owned,{},admin)).status,409);
 assert.equal((await req('admin/bookings/customer-price',{id:owned,total_cents:13000},admin)).status,409);
 const delivered=[];const previous=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{delivered.push(JSON.parse(options.body));return Response.json({id:'synthetic'});};
 try{
  await req('customer/request-link',{email:exampleEmail});
  const token=delivered[0].text.match(/\/my-orders#([a-f0-9]{64})/)[1];
  const session=cookie(await req('customer/redeem',{token}));assert.ok(session);
  assert.equal((await req('customer/cash-receipt/pdf?id='+other,undefined,session)).status,404);
  const own=await req(pdf,undefined,session);
  assert.equal(own.status,200);assert.equal(own.headers.get('cache-control'),'private, no-store');assert.match(own.headers.get('content-disposition'),/PK-K-/);
  const original=Buffer.from(await own.arrayBuffer());assert.equal((await PDFDocument.load(original)).getPageCount(),1);
  if(process.env.CASH_QA_PDF)writeFileSync(process.env.CASH_QA_PDF,original);
  const order=(await (await req('customer/order?id='+owned,undefined,session)).json()).order;
  assert.equal(order.price.due_cents,0);assert.equal(order.price.cash_paid_cents,12984);assert.equal(order.cash_receipt.number,receipt.label);assert.equal(order.visit_acknowledgement,null);
  assert.equal((await req('customer/acknowledge-visit',{id:owned,acknowledged:true},session)).status,200);
  const withAck=Buffer.from(await (await req(pdf,undefined,session)).arrayBuffer());
  assert.notDeepEqual(withAck,original);
  if(process.env.CASH_QA_PDF)writeFileSync(process.env.CASH_QA_PDF.replace('.pdf','-ack.pdf'),withAck);
  const corrected=await req(endpoint,{...body,replaces:receipt.number,address:'Testikatu 2, Kitee'},admin);
  assert.equal(corrected.status,201);
  const second=sql.prepare('SELECT * FROM cash_receipts ORDER BY number DESC').get();
  assert.equal(second.replaces,first.number);assert.equal(second.cash_cents,12984);
  assert.equal(JSON.parse(second.document).serviceAddress,'Testikatu 2, Kitee');
  assert.equal(sql.prepare('SELECT document FROM cash_receipts WHERE number=?').get(first.number).document,first.document);
 }finally{globalThis.fetch=previous;}
});

test('cash admin offers preview fields with no submission before owner confirmation',async()=>{
 const dom=new JSDOM('<article></article>'),{document,Event}=dom.window;
 const card=document.querySelector('article'),calls=[];
 dom.window.confirm=()=>false;
 const response={fields:{address:'Testikatu 1, Kitee',serviceFi:'Käynti',serviceRu:'Визит',paidOn:'2025-12-30'},serviceDay:'2025-12-30',draftDay:'2025-12-30',blocker:'',receipt:null,cash_cents:12984};
 appendCashReceipt(card,{id:'test',status:'confirmed',final_status:'completed'},async(...x)=>{calls.push(x);return response;});
 const panel=card.querySelector('details');panel.open=true;panel.dispatchEvent(new Event('toggle'));
 await new Promise(resolve=>setImmediate(resolve));assert.match(panel.textContent,/129,84/);
 assert.equal(panel.querySelector('input').value,response.fields.address);
 panel.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}));
 assert.ok(calls.every(call=>!call[1]));
 dom.window.close();
});

test('a visit marked completed but dated in the future has a specific blocker and issues no receipt',async()=>{
 const {seed,req,env,sql}=fixture();
 const future=seed({minute:'00',day:'2099-12-30'}),past=seed({minute:'10',completed:false});
 const admin=cookie(await req('admin/login',{password:env.ADMIN_PASSWORD}));
 const endpoint='admin/bookings/cash-receipt';
 const draft=await req(endpoint+'?id='+future,undefined,admin);
 assert.equal(draft.status,200);
 const data=await draft.json();
 assert.match(data.blocker,/визит запланирован на 30\.12\.2099/i);
 assert.match(data.blocker,/нельзя оформить заранее/);
 assert.equal(data.receipt,null);
 const blocked=await req(endpoint,{id:future,acknowledgedCash:true,expected_cash_cents:12984,paidOn:'2099-12-30'},admin);
 assert.equal(blocked.status,409);
 assert.equal((await blocked.json()).error,data.blocker);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM cash_receipts').get().n,0);
 const oldDraft=await req(endpoint+'?id='+past,undefined,admin);
 assert.equal((await oldDraft.json()).blocker,'После визита отметьте заказ «Выполнено».');
});
