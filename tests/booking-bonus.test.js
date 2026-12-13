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
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{for(const entry of entries)entry.run();sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const seed=(day,status='confirmed',completed=true)=>{
  const slot=crypto.randomUUID(),id=crypto.randomUUID();
  sql.prepare("INSERT INTO slots(id,start_at,end_at,created_at,status) VALUES(?,?,?,?,'open')").run(slot,day+'T10:00',day+'T10:30',day);
  sql.prepare('INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(id,slot,'Сказка','Тест','0000000000','Kitee','Тест',status,day);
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
test('completed paid visit gives one code; a friend can apply it once, then earn their own code',async()=>{
 const {sql,db,seed}=fixture();
 const source=seed('2020-12-01');
 const issued=await issueBookingBonus(db,source);
 assert.match(issued.code,/^BONUS-[A-F0-9]{20}$/);
 assert.equal(issued.expires,bookingBonusCalendar().expires);
 assert.equal((await issueBookingBonus(db,source)).code,issued.code);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gift_codes').get().n,1);
 const available=await availableGiftCode(db,issued.code);
 assert.equal(available.value,500);
 assert.equal(discountVisit({base:5000,travel:0,total:5000},available).total,4500);
 const friend=seed('2020-12-02');
 sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,friend,'2020-12-02');
 assert.equal(await availableGiftCode(db,issued.code),undefined);
 assert.throws(()=>sql.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').run(issued.code,crypto.randomUUID(),'2020-12-03'),/UNIQUE/);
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
test('only the owner can issue a bonus and the owner must mark full payment',async()=>{
 const {db,seed}=fixture();
 const env={DB:db,ADMIN_PASSWORD:'test-only-password',SESSION_SECRET:'test-only-session-key'.repeat(3)};
 const origin='https://calendar.test';
 const body={id:seed('2020-12-11'),paidInFull:true};
 const req=(path,body,cookie='')=>worker.fetch(new Request(origin+'/api/admin/'+path,{method:'POST',headers:{Origin:origin,Cookie:cookie},body:JSON.stringify(body)}),env,{});
 assert.equal((await req('bookings/issue-bonus',body)).status,401);
 const login=await req('login',{password:env.ADMIN_PASSWORD});
 assert.equal(login.status,200);
 const cookie=login.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await req('bookings/issue-bonus',{...body,paidInFull:false},cookie)).status,400);
 assert.equal((await req('bookings/issue-bonus',body,cookie)).status,200);
});
