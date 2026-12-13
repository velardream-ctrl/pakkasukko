import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {bookingBonusCalendar,issueBookingBonus} from '../src/booking-bonus.js';
import {availableGiftCode} from '../src/gift-codes.js';
import {discountVisit} from '../docs/gift-codes.js';
import worker from '../src/worker.js';

const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 function stmt(text,args=[]){
  const q=sql.prepare(text);
  return {bind:(...params)=>stmt(text,params),first:()=>q.get(...args),
   all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{const results=entries.map(entry=>entry.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const seed=(day,status='confirmed',completed=true,email='client-'+crypto.randomUUID()+'@example.test')=>{
  const slot=crypto.randomUUID(),id=crypto.randomUUID();
  sql.prepare("INSERT INTO slots(id,start_at,end_at,created_at,status) VALUES(?,?,?,?,'open')").run(slot,day+'T10:00',day+'T10:30',day);
  sql.prepare('INSERT INTO bookings(id,slot_id,service,name,phone,email,city,address,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(id,slot,'Сказка','Тест','0000000000',email,'Kitee','Тест',status,day);
  if(completed)sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'completed')").run(id);
  return id;
 };
 return {sql,db,seed};
}
test('Finnish New Year is the loyalty coupon cutoff, including the final seconds of December',()=>{
 const cutoff=bookingBonusCalendar(new Date('2026-12-31T21:59:59Z'));
 assert.equal(cutoff.expires,'2026-12-31');
 assert.equal(new Date(cutoff.cutoff*1000).toISOString(),'2026-12-31T22:00:00.000Z');
 assert.equal(bookingBonusCalendar(new Date('2026-12-31T22:00:00Z')).expires,'2027-12-31');
});
test('confirmed future visit before payment gives one code for a friend, who can later earn a gift',async()=>{
 const {sql,db,seed}=fixture();
 const source=seed('2099-12-01','confirmed',false,' owner@example.test ');
 const issued=await issueBookingBonus(db,source);
 assert.match(issued.code,/^BONUS-[A-F0-9]{20}$/);
 assert.equal(issued.expires,bookingBonusCalendar().expires);
 assert.equal((await issueBookingBonus(db,source)).code,issued.code);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gift_codes').get().n,1);
 const available=await availableGiftCode(db,issued.code);
 assert.equal(available.value,500);
 assert.equal(discountVisit({base:5000,travel:0,total:5000},available).total,4500);
 assert.equal(await availableGiftCode(db,issued.code,' OWNER@example.test '),undefined);
 const self=seed('2099-12-02','pending',false,'OWNER@example.test');
 assert.throws(()=>sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,self,'2026-12-02'),/gift code unavailable/);
 const friend=seed('2099-12-03','confirmed',false,'friend@example.test');
 assert.equal((await availableGiftCode(db,issued.code,'friend@example.test')).value,500);
 sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,friend,'2020-12-02');
 assert.equal(await availableGiftCode(db,issued.code),undefined);
 const other=seed('2099-12-04','pending',false);
 assert.throws(()=>sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,other,'2020-12-03'),/UNIQUE/);
 assert.notEqual((await issueBookingBonus(db,friend)).code,issued.code);
});
test('cancelled slot releases only the gift bonus and expired bonus cannot be applied',async()=>{
 const {sql,db,seed}=fixture();
 const issued=await issueBookingBonus(db,seed('2020-12-03'));
 const pending=seed('2099-12-25','pending',false);
 sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,pending,'2026-12-10');
 sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'cancelled')").run(pending);
 assert.equal((await availableGiftCode(db,issued.code)).code,issued.code);
 const oldCode='PK-ORIGINAL';
 sql.prepare("INSERT INTO gift_codes VALUES(?,'fixed',1000,'gifted',NULL,'2026-12-10')").run(oldCode);
 const existing=seed('2099-12-26','pending',false);
 sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(oldCode,existing,'2026-12-10');
 sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'cancelled')").run(existing);
 assert.equal(await availableGiftCode(db,oldCode),undefined);
 sql.prepare('UPDATE booking_bonuses SET expires_unix=unixepoch() WHERE code=?').run(issued.code);
 assert.equal(await availableGiftCode(db,issued.code),undefined);
 assert.throws(()=>sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,crypto.randomUUID(),'2026-12-10'),/gift code unavailable/);
 assert.equal(await issueBookingBonus(db,pending),undefined);
});
test('only the owner can issue a bonus, after an explicit activation and without payment',async()=>{
 const {db,seed}=fixture();
 const env={DB:db,ADMIN_PASSWORD:'test-only-password',SESSION_SECRET:'test-only-session-key'.repeat(3)};
 const origin='https://calendar.test';
 const body={id:seed('2099-12-11','confirmed',false),activateForFriend:true};
 const req=(path,body,cookie='')=>worker.fetch(new Request(origin+'/api/admin/'+path,{method:'POST',headers:{Origin:origin,Cookie:cookie},body:JSON.stringify(body)}),env,{});
 assert.equal((await req('bookings/issue-bonus',body)).status,401);
 const login=await req('login',{password:env.ADMIN_PASSWORD});
 assert.equal(login.status,200);
 const cookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await req('bookings/issue-bonus',{...body,activateForFriend:false,paidInFull:true},cookie)).status,400);
 assert.equal((await req('bookings/issue-bonus',body,cookie)).status,200);
});

test('unconfirmed and cancelled sources cannot issue or redeem a gift',async()=>{
 const {sql,db,seed}=fixture();
 const source=seed('2099-12-20','confirmed',false);
 const pending=seed('2099-12-21','pending',false);
 const missingEmail=seed('2099-12-22','confirmed',false,'');
 assert.equal(await issueBookingBonus(db,pending),undefined);
 assert.equal(await issueBookingBonus(db,missingEmail),undefined);
 const issued=await issueBookingBonus(db,source);
 assert.equal((await availableGiftCode(db,issued.code)).code,issued.code);
 sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'cancelled')").run(source);
 assert.equal(await availableGiftCode(db,issued.code),undefined);
 assert.equal(await issueBookingBonus(db,source),undefined);
 assert.throws(()=>sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,pending,'2026-12-10'),/gift code unavailable/);
});

test('owner confirming a new visit creates one gift atomically, without payment or mail',async()=>{
 const {sql,db,seed}=fixture();
 const env={DB:db,ADMIN_PASSWORD:'test-only-password',SESSION_SECRET:'test-only-session-key'.repeat(3)};
 const origin='https://calendar.test';
 const req=(path,body,cookie='')=>worker.fetch(new Request(origin+'/api/admin/'+path,{method:'POST',headers:{Origin:origin,Cookie:cookie},body:JSON.stringify(body)}),env,{});
 const login=await req('login',{password:env.ADMIN_PASSWORD});
 const cookie=login.headers.get('Set-Cookie').split(';')[0];
 const pending=seed('2099-12-11','pending',false,'customer@example.test');
 const old=seed('2099-12-12','confirmed',false,'old@example.test');
 const noEmail=seed('2099-12-13','pending',false,'');
 const occupied=seed('2099-12-14','pending',false,'racing@example.test');
 const cancelled=seed('2099-12-15','pending',false,'cancelled@example.test');
 const declined=seed('2099-12-16','pending',false,'declined@example.test');
 const prepay=seed('2099-12-17','pending',false,'reservation@example.test');
 sql.prepare("INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,'Price not changed')").run(pending,JSON.stringify({total:12000}));
 sql.prepare("INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,'Wait for prepayment')").run(prepay,JSON.stringify({prepayment:{amount:4500}}));
 sql.prepare("INSERT INTO booking_details(booking_id,final_status) VALUES(?,'cancelled')").run(cancelled);
 sql.prepare("UPDATE slots SET status='blocked' WHERE id=(SELECT slot_id FROM bookings WHERE id=?)").run(occupied);
 const confirm=(id,session=cookie)=>req('bookings/status',{id,status:'confirmed'},session);
 const giftFor=id=>sql.prepare('SELECT code FROM booking_bonuses WHERE source_booking_id=?').get(id)?.code;
 assert.equal((await confirm(pending,'')).status,401);
 assert.equal(giftFor(pending),undefined);
 assert.equal((await confirm(old)).status,409);
 assert.equal(giftFor(old),undefined);
 assert.equal((await confirm(prepay)).status,409);
 assert.equal(giftFor(prepay),undefined);
 assert.equal((await confirm(occupied)).status,409);
 assert.equal(giftFor(occupied),undefined);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gift_codes').get().n,0);
 assert.equal(sql.prepare('SELECT status FROM bookings WHERE id=?').get(occupied).status,'pending');
 assert.equal((await confirm(cancelled)).status,409);
 assert.equal(giftFor(cancelled),undefined);
 assert.equal((await req('bookings/status',{id:declined,status:'declined'},cookie)).status,200);
 assert.equal(giftFor(declined),undefined);
 assert.equal((await confirm(noEmail)).status,200);
 assert.equal(giftFor(noEmail),undefined);
 const saved=await confirm(pending);
 assert.equal(saved.status,200);assert.deepEqual(await saved.json(),{ok:true});
 const automatic=giftFor(pending);
 assert.match(automatic,/^BONUS-[A-F0-9]{20}$/);
 assert.equal((await availableGiftCode(db,automatic,'friend@example.test')).value,500);
 assert.equal(await availableGiftCode(db,automatic,' CUSTOMER@example.test '),undefined);
 assert.equal(sql.prepare('SELECT snapshot FROM booking_quotes WHERE booking_id=?').get(pending).snapshot,JSON.stringify({total:12000}));
 const [replay,manual]=await Promise.all([confirm(pending),req('bookings/issue-bonus',{id:pending,activateForFriend:true},cookie)]);
 assert.equal(replay.status,409);
 assert.equal((await manual.json()).bonus.code,automatic);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gift_codes').get().n,1);
 assert.equal((await req('bookings/issue-bonus',{id:old,activateForFriend:true},cookie)).status,200);
 assert.ok(giftFor(old));assert.notEqual(giftFor(old),automatic);
});
