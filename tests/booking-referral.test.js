import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {appendBookingReferral,focusReferralBooking,referralCardId} from '../docs/booking-referral.js';
import {issueBookingBonus} from '../src/booking-bonus.js';
import worker from '../src/worker.js';

const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');

test('only the owner can see which customer referred a newly received holiday order',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 function stmt(text,args=[]){
  const q=sql.prepare(text);
  return {bind:(...params)=>stmt(text,params),first:()=>q.get(...args),
   all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{const results=entries.map(e=>e.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const donor=crypto.randomUUID(),recipient=crypto.randomUUID(),ordinary=crypto.randomUUID();
 function seed(i,id,name,email,city,address,status){
  const slot=crypto.randomUUID();
  sql.prepare("INSERT INTO slots(id,start_at,end_at,status,created_at) VALUES(?,?,?,'open','2026')").run(slot,'2099-12-2'+i+'T10:00','2099-12-2'+i+'T10:30');
  sql.prepare("INSERT INTO bookings(id,slot_id,status,service,name,phone,city,address,created_at,email) VALUES(?,?,?,'home',?,'0000000000',?,?,'2026',?)").run(id,slot,status,name,city,address,email);
 }
 seed(1,donor,'Тестовый рекомендатель','donor@example.test','Savonlinna','Лесная улица, тестовый 3','confirmed');
 seed(2,recipient,'Тестовый получатель','recipient@example.test','Kitee','Тестовый 2','pending');
 seed(3,ordinary,'Обычный сертификат','ordinary@example.test','Kitee','Тестовый 4','pending');
 sql.prepare('INSERT INTO portal_original_times(booking_id,requested_start,requested_end) VALUES(?,?,?)').run(donor,'2099-12-19T13:00','2099-12-19T13:30');
 sql.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'confirmed','home',0)").run(recipient);
 sql.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'confirmed','home',0)").run(donor);
 const issued=await issueBookingBonus(db,donor);
 const env={DB:db,SESSION_SECRET:'test-referral-secret'.repeat(4),ADMIN_PASSWORD:'test-only-password',OWNER_EMAIL:'santa@example.test',RESEND_API_KEY:'synthetic',FROM_EMAIL:'santa@example.test'};
 const origin='https://calendar.test';
 async function req(path,body,cookie=''){
  const pending=[];
  const response=await worker.fetch(new Request(origin+'/api/'+path,{method:body===undefined?'GET':'POST',
   headers:{Origin:origin,Cookie:cookie,'CF-Connecting-IP':'192.0.2.1'},
   body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil:job=>pending.push(job)});
  await Promise.all(pending);return response;
 }
 const privacyPattern=/Тестовый рекомендатель|Лесная улица|donor@example.test/;
 const check=await req('gift-code',{code:issued.code});
 assert.equal(check.status,200);assert.doesNotMatch(await check.text(),privacyPattern);
 const redeemedAt='2026-12-13T16:38:24.020Z';
 sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,recipient,redeemedAt);
 assert.notEqual((await req('gift-code',{code:issued.code})).status,200);
 assert.throws(()=>sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,ordinary,redeemedAt),/UNIQUE constraint/);
 sql.prepare("INSERT INTO gift_codes VALUES(?,'certificate',500,'gifted',NULL,'2026')").run('PK-TEST-CERTIFICATE');
 sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run('PK-TEST-CERTIFICATE',ordinary,'2026-12-13');
 assert.equal((await req('admin/dashboard')).status,401);
 const login=await req('admin/login',{password:env.ADMIN_PASSWORD});
 const admin=login.headers.get('Set-Cookie').split(';')[0];
 const dashboard=await (await req('admin/dashboard',undefined,admin)).json();
 const row=dashboard.bookings.find(b=>b.id===recipient);
 assert.equal(row.referral_code,issued.code);
 assert.equal(row.referral_booking_id,donor);
 assert.equal(row.referral_name,'Тестовый рекомендатель');
 assert.equal(row.referral_city,'Savonlinna');
 assert.equal(row.referral_address,'Лесная улица, тестовый 3');
 assert.equal(row.referral_requested_start,'2099-12-19T13:00');
 assert.doesNotMatch(JSON.stringify(row),/donor@example.test/);
 assert.equal(dashboard.bookings.find(b=>b.id===ordinary).referral_code,null);
 assert.equal(dashboard.bookings.find(b=>b.id===donor).referral_booking_id,null);
 const mail=[];const previous=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');mail.push(JSON.parse(options.body));return Response.json({id:'synthetic'});
 };
 try{
  assert.equal((await req('customer/request-link',{email:'recipient@example.test'})).status,200);
  assert.equal(mail.length,1);const token=mail[0].text.match(/\/my-orders#([a-f0-9]{64})/)?.[1];assert.ok(token);
  const successful=await req('customer/redeem',{token});assert.equal(successful.status,200);
  const client=successful.headers.get('Set-Cookie').split(';')[0];
  const visibleOrder=await req('customer/order?id='+recipient,undefined,client);
  assert.equal(visibleOrder.status,200);assert.doesNotMatch(await visibleOrder.text(),privacyPattern);
  assert.equal((await req('customer/order?id='+donor,undefined,client)).status,404);
  assert.equal((await req('customer/order-price?id='+donor,undefined,client)).status,404);
  await req('customer/request-link',{email:'donor@example.test'});
  const donorToken=mail.at(-1).text.match(/\/my-orders#([a-f0-9]{64})/)?.[1];assert.ok(donorToken);
  const ownSession=await req('customer/redeem',{token:donorToken});
  const ownerCookie=ownSession.headers.get('Set-Cookie').split(';')[0];
  const ownOrder=(await (await req('customer/order?id='+donor,undefined,ownerCookie)).json()).order;
  assert.equal(ownOrder.bonus,null);
  assert.equal(ownOrder.bonus_used_at,redeemedAt);
  assert.equal(ownOrder.friend_gift_pending,false);
  const refresh=(await (await req('customer/order-price?id='+donor,undefined,ownerCookie)).json());
  assert.equal(refresh.bonus,null);
  assert.equal(refresh.bonus_used_at,redeemedAt);
  assert.doesNotMatch(JSON.stringify(ownOrder),new RegExp(issued.code));
  assert.doesNotMatch(JSON.stringify(ownOrder),/recipient@example.test|Тестовый получатель/);
 }finally{globalThis.fetch=previous;}
 sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'cancelled')").run(recipient);
 const released=(await (await req('admin/dashboard',undefined,admin)).json()).bookings.find(b=>b.id===recipient);
 assert.equal(released.referral_code,null);
});

test('referral notice on the received order shows the original request and opens the source',()=>{
 const dom=new JSDOM('<article id="recipient"></article><article id="booking-source"></article>');
 const d=dom.window.document;
 const card=d.getElementById('recipient');let opened=false;
 const notice=appendBookingReferral(card,{
  referral_booking_id:'source',referral_code:'BONUS-SYNTHETIC',referral_name:'<b>Тест</b>',referral_city:'Savonlinna',
  referral_address:'Лесная улица',referral_requested_start:'2099-12-19T13:00'
 },()=>{opened=focusReferralBooking(d,'source');});
 assert.match(notice.textContent,/Заказ по рекомендации: <b>Тест<\/b>/);
 assert.match(notice.textContent,/BONUS-SYNTHETIC/);assert.match(notice.textContent,/Savonlinna, Лесная улица · 19.12.2099 в 13:00/);
 assert.equal(notice.querySelector('b'),null);
 notice.querySelector('button').click();assert.equal(opened,true);
 assert.equal(d.activeElement.id,referralCardId('source'));
 assert.equal(appendBookingReferral(card,{}),null);
 dom.window.close();
});

test('referral navigation expands and focuses a collapsed source without opening other orders',()=>{
 const dom=new JSDOM('<details id="booking-source"><summary>Рекомендатель</summary><p>Детали</p></details><details id="booking-other"><summary>Другой заказ</summary></details>');
 const d=dom.window.document,source=d.getElementById('booking-source'),summary=source.querySelector('summary');
 let scrolled;
 summary.scrollIntoView=options=>{scrolled=options;};
 assert.equal(source.open,false);
 assert.equal(focusReferralBooking(d,'source'),true);
 assert.equal(source.open,true);
 assert.equal(d.getElementById('booking-other').open,false);
 assert.equal(d.activeElement,summary);
 assert.deepEqual(scrolled,{block:'center'});
 dom.window.close();
});
