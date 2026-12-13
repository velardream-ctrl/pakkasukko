import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {PDFDocument} from 'pdf-lib';
import {JSDOM} from 'jsdom';
import {mountFinanceArchive} from '../docs/finance-archive.js';
import worker from '../src/worker.js';
const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');

function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 function stmt(text,args=[]){
  const q=sql.prepare(text);
  return {bind:(...params)=>stmt(text,params),first:()=>q.get(...args),
   all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{const results=entries.map(e=>e.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const env={DB:db,SESSION_SECRET:'test-archive-secret'.repeat(4),ADMIN_PASSWORD:'test-only-password'};
 const origin='https://calendar.test';
 let session='';
 async function req(path,body,auth=true){
  const pending=[];
  const response=await worker.fetch(new Request(origin+'/api/'+path,{method:body===undefined?'GET':'POST',
   headers:{Origin:origin,Cookie:auth?session:'','CF-Connecting-IP':'192.0.2.1','Content-Type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil:job=>pending.push(job)});
  await Promise.all(pending);return response;
 }
 async function login(){
  const response=await req('admin/login',{password:env.ADMIN_PASSWORD});
  session=response.headers.get('set-cookie').split(';')[0];
 }
 let hour=8;
 function visit({id=crypto.randomUUID(),date='2026-12-20',final=null,status='confirmed',total=10000}={}){
  const slot=crypto.randomUUID(),time=String(hour++).padStart(2,'0');
  sql.prepare("INSERT INTO slots(id,start_at,end_at,status,created_at) VALUES(?,?,?,'open','2026')").run(slot,date+'T'+time+':00',date+'T'+time+':30');
  sql.prepare("INSERT INTO bookings(id,slot_id,status,service,name,phone,city,address,created_at) VALUES(?,?,?,'home','Test buyer','0000000000','Kitee','Test 1','2026')").run(id,slot,status);
  if(final)sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,?)").run(id,final);
  if(total!=null)sql.prepare("INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,'Test')").run(id,JSON.stringify({total,base:total,travel:0}));
  return id;
 }
 function video({status='completed',label='25 €',date='2026-12-12'}={}){
  const id=crypto.randomUUID();
  sql.prepare("INSERT INTO video_orders(id,service_id,service,delivery_date,name,email,price_label,status,created_at) VALUES(?,'video','Тестовое видео',?,'Test buyer','test@example.test',?,?,'2026')").run(id,date,label,status);
  return id;
 }
 return {sql,req,login,visit,video};
}
async function pdfSample(label='fixture'){
 const pdf=await PDFDocument.create();pdf.addPage().drawText(label);
 const bytes=await pdf.save();return Buffer.from(bytes).toString('base64');
}

test('private original PDF import links five completed videos once, returns exact bytes, and never writes mail',async()=>{
 const {sql,req,login,video}=fixture();const videos=Array.from({length:5},()=>video());
 const base64=await pdfSample(),entry={number:'  EXT 7 ',buyer:'Test buyer',issued:'2026-12-07',amountCents:12500,received:true,paidOn:null,videoIds:videos,base64};
 assert.equal((await req('admin/finance/import',entry,false)).status,401);
 await login();
 const importResult=await req('admin/finance/import',entry);
 assert.equal(importResult.status,201,await importResult.clone().text());
 const {id}=await importResult.json();
 assert.equal((await req('admin/finance/pdf?id='+id,undefined,false)).status,401);
 const download=await req('admin/finance/pdf?id='+id);
 assert.equal(download.status,200);assert.equal(download.headers.get('cache-control'),'private, no-store');
 assert.match(download.headers.get('content-disposition'),/^attachment;/);
 assert.equal(Buffer.from(await download.arrayBuffer()).toString('base64'),base64);
 const get=async()=>(await (await req('admin/finance/ledger')).json());
 let data=await get();
 assert.equal(data.totals.invoices,1);assert.equal(data.totals.received_cents,12500);assert.equal(data.totals.undated_cents,12500);
 assert.equal(data.rows[0].videos.length,5);assert.equal(data.rows[0].paid_on,null);
 assert.equal(data.forecast.completed_due_cents,0);assert.equal(data.forecast.completed_orders,5);
 assert.equal(data.forecast.potential_total_cents,12500);
 assert.doesNotMatch(JSON.stringify(data),/pdf_sha256|pdf_base64/);
 assert.equal((await req('admin/finance/import',{...entry,number:'ext7',base64:await pdfSample('other')})).status,409);
 assert.equal((await req('admin/finance/import',{...entry,number:'different number'})).status,409);
 assert.equal((await req('admin/finance/import',{...entry,number:'new',base64:await pdfSample('different'),videoIds:[videos[0]]})).status,409);
 assert.equal((await req('admin/finance/import',{...entry,number:'not a PDF',base64:Buffer.from('not a PDF document').toString('base64')})).status,400);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM finance_imports').get().n,1);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM finance_video_invoice_links').get().n,5);
 assert.equal((await req('admin/finance/mark-paid',{id,type:'import',expectedCents:12500,received:true,paidOn:'2026-12-07'})).status,200);
 data=await get();assert.equal(data.totals.undated_cents,0);assert.equal(data.rows[0].paid_on,'2026-12-07');
 assert.equal((await req('admin/finance/mark-paid',{id,type:'import',expectedCents:12500,received:true,paidOn:'2026-12-08'})).status,409);
 assert.equal((await req('admin/video-orders/purge',{id:videos[0]})).status,409);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);
});

test('ledger nets refunds and counts only latest cash receipt, paid balance and actual unpaid forecast',async()=>{
 const {sql,req,login,visit,video}=fixture();
 const invoiceId=visit({final:'completed'}),cashId=visit({final:'completed'}),expectedId=visit(),pending=visit({status:'pending'}),
  canceled=visit({final:'cancelled'}),unknown=visit({total:null});
 const testId=visit({id:'c74040e4-3b25-4722-9022-20c0bc5e44e6',total:999999});
 video({status:'confirmed',label:'25 €'});video({status:'completed',label:'от 45 €'});video({status:'pending',label:'1000 €'});
 const advance=(id)=>sql.prepare(`INSERT INTO prepayment_requests(booking_id,amount,refunded_amount,status,document,issued_at,due_date,paid_at,refunded_at)
  VALUES(?,3000,500,'paid','{}','2026-12-01T10:00:00Z','2026-12-08','2026-12-07T10:00:00Z','2026-12-09T10:00:00Z')`).run(id);
 advance(invoiceId);
 sql.prepare("INSERT INTO prepayment_events(booking_id,action,amount,created_at) VALUES(?,'refunded',500,'2026-12-09T10:00:00Z')").run(invoiceId);
 const doc={issued:'2026-12-11',buyer:'Test buyer',total:10000,advancePaid:2500,remaining:7500};
 const issued=sql.prepare("INSERT INTO invoices(booking_id,document) VALUES(?,?)").run(invoiceId,JSON.stringify(doc)).lastInsertRowid;
 for(const id of [expectedId,pending,canceled,testId])assert.ok(id);
 const cashReceipt=sql.prepare("INSERT INTO cash_receipts(booking_id,replaces,document,cash_cents,issued_at) VALUES(?,?,?,?,?)");
 const first=cashReceipt.run(cashId,null,JSON.stringify({issued:'2026-12-12',paidOn:'2026-12-12'}),10000,'2026-12-12').lastInsertRowid;
 cashReceipt.run(cashId,first,JSON.stringify({issued:'2026-12-13',paidOn:'2026-12-12'}),10000,'2026-12-13');
 await login();
 const get=async query=>(await (await req('admin/finance/ledger'+(query||''))).json());
 let data=await get();
 assert.deepEqual(data.totals,{received_cents:12500,refunds_cents:500,undated_cents:0,invoices:2,receipts:1});
 assert.deepEqual(data.forecast,{received_cents:12500,confirmed_due_cents:12500,completed_due_cents:7500,confirmed_orders:3,completed_orders:3,unknown_price_orders:2,potential_total_cents:32500});
 const mark={type:'final',id:issued,received:true,expectedCents:7500,paidOn:'2026-12-13'};
 assert.equal((await req('admin/finance/mark-paid',{...mark,expectedCents:10000})).status,409);
 assert.equal((await req('admin/finance/mark-paid',mark)).status,200);
 assert.equal((await req('admin/finance/mark-paid',mark)).status,200);
 data=await get();assert.equal(data.totals.received_cents,20000);assert.equal(data.forecast.completed_due_cents,0);
 assert.equal(data.forecast.potential_total_cents,32500);
 const partial=await get('?from=2026-12-07&to=2026-12-08');
 assert.equal(partial.totals.received_cents,3000);assert.equal(partial.totals.refunds_cents,0);
});

test('owner Finance renders actual receipts, forecast, and preserves a pending payment form on automatic update',async()=>{
 const html=readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://calendar.test/admin#finance'});
 try{
  const {document,Event}=dom.window,calls=[];
  const data={totals:{received_cents:12500,refunds_cents:0,undated_cents:12500,invoices:1,receipts:0},
   from:'2026-12-01',to:'2027-01-31',forecast:{received_cents:12500,confirmed_due_cents:0,completed_due_cents:0,
    potential_total_cents:12500,confirmed_orders:0,completed_orders:5,unknown_price_orders:0},
   rows:[{type:'import',id:'fixture',number:'7',buyer:'Test buyer',issued:'2026-12-07',amount:12500,paid:true,paid_on:null,
    can_mark:true,pdf:'/api/admin/finance/pdf?id=fixture',videos:[]}]};
  const page=mountFinanceArchive(document,dom.window,async(path,method,payload)=>{
   calls.push({path,method,payload});return data;
  });
  assert.equal(await page.reload(),true);
  assert.match(document.getElementById('financeReceived').textContent,/125,00/);
  assert.match(document.getElementById('financeUndated').textContent,/Оплачено, дата не указана/);
  assert.match(document.getElementById('campaignForecast').textContent,/Потенциал кампании/);
  const mark=document.querySelector('.finance-mark-paid');mark.open=true;
  const input=mark.querySelector('input[type=date]');input.value='2026-12-07';
  assert.equal(await page.reload(),false);assert.equal(input.value,'2026-12-07');
  assert.equal(calls.length,1);
  mark.querySelector('input[type=checkbox]').checked=true;
  mark.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls.find(x=>x.method==='POST').payload,{id:'fixture',type:'import',expectedCents:12500,received:true,paidOn:'2026-12-07'});
 }finally{dom.window.close();}
});

test('owner can mark exact test orders; forecast excludes them without changing the order, slot or amount',async()=>{
 const {sql,req,login,visit,video}=fixture();const id=visit({total:19800}),vid=video({status:'confirmed',label:'25 €'});
 const flag=(kind,id,marked,auth=true)=>req('admin/finance/test-order',{kind,id,marked},auth);
 assert.equal((await flag('booking',id,true,false)).status,401);
 await login();
 const ledger=async()=>(await (await req('admin/finance/ledger')).json()).forecast;
 assert.equal((await ledger()).confirmed_due_cents,22300);
 assert.equal((await flag('booking',id,true)).status,200);
 assert.equal((await flag('video',vid,true)).status,200);
 assert.equal((await ledger()).confirmed_due_cents,0);
 const owner=await (await req('admin/dashboard')).json();
 assert.equal(owner.bookings.find(x=>x.id===id).is_test,1);
 const videos=await (await req('admin/video-orders')).json();
 assert.equal(videos.orders.find(x=>x.id===vid).is_test,1);
 const saved=sql.prepare('SELECT b.status,s.status AS slot_status,json_extract(q.snapshot,?) AS cost FROM bookings b JOIN slots s ON s.id=b.slot_id JOIN booking_quotes q ON q.booking_id=b.id WHERE b.id=?').get('$.total',id);
 assert.deepEqual({...saved},{status:'confirmed',slot_status:'open',cost:19800});
 assert.equal((await flag('booking',id,false)).status,200);
 assert.equal((await ledger()).confirmed_due_cents,19800);
 sql.prepare("INSERT INTO invoices(booking_id,document) VALUES(?,?)").run(id,JSON.stringify({issued:'2026-12-07',total:19800,remaining:19800}));
 assert.equal((await flag('booking',id,true)).status,409);
 assert.equal((await ledger()).confirmed_due_cents,19800);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM messages').get().n,0);
});
