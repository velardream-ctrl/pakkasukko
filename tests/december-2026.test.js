import test from 'node:test';
import assert from 'node:assert/strict';
import {decemberSlots,decemberSlotAllowed,cityEnd,defaultDecemberReturnBy,normalizeDecemberReturnBy,validReturnBy} from '../docs/december-availability.js';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {nightOnlyFare,applyDecember2026} from '../src/december-2026.js';
import {holidayInfo,defaultFare,validFare} from '../docs/fares.js';
import {launchHolidayRules} from '../src/competitive-tariffs.js';
test('December schedule contains 30-minute slots, no dates after 23 December, and safe city-specific cutoffs',()=>{
 const slots=decemberSlots();assert.ok(slots.length>0);
 assert.equal(slots[0].start_at,'2026-12-02T10:00');assert.equal(slots.at(-1).end_at,'2026-12-23T19:00');
 for(const s of slots){assert.equal((Date.parse(s.end_at+'Z')-Date.parse(s.start_at+'Z'))/60000,30);assert.ok(decemberSlotAllowed(s,'Kitee'));assert.equal(decemberSlotAllowed(s,'Helsinki'),false);}
 const s=(day,start,end)=>({start_at:'2026-12-'+day+'T'+start,end_at:'2026-12-'+day+'T'+end});
 const cutoffs=defaultDecemberReturnBy();
 assert.equal(decemberSlotAllowed(s('02','11:00','11:30'),'Савонлинна',cutoffs['2026-12-02']),true);
 assert.equal(decemberSlotAllowed(s('02','11:30','12:00'),'Savonlinna',cutoffs['2026-12-02']),false);
 assert.equal(decemberSlotAllowed(s('03','12:00','12:30'),'Joensuu',cutoffs['2026-12-03']),true);
 assert.equal(decemberSlotAllowed(s('03','12:30','13:00'),'Joensuu',cutoffs['2026-12-03']),false);
 assert.equal(decemberSlotAllowed(s('15','18:30','19:00'),'Savonlinna'),true);
 assert.equal(decemberSlotAllowed(s('24','17:30','18:00'),'Helsinki'),true);
 for(const day of ['21','22','23']){
  assert.equal(cityEnd('2026-12-'+day,'Kitee'),null);
  assert.equal(decemberSlotAllowed(s(day,'18:30','19:00'),'Savonlinna'),true);
  assert.equal(decemberSlotAllowed(s(day,'19:00','19:30'),'Kitee'),true);
  assert.equal(decemberSlotAllowed(s(day,'18:30','19:00'),'Helsinki'),false);
 }
});
test('manually opened calendar times are not limited by the initial timetable; travel cutoff is editable',()=>{
 const slot={start_at:'2026-12-16T18:00',end_at:'2026-12-16T18:30'};
 const defaults=defaultDecemberReturnBy();
 assert.equal(decemberSlotAllowed(slot,'Kitee',defaults['2026-12-16']),true);
 assert.equal(decemberSlotAllowed(slot,'Joensuu',defaults['2026-12-16']),false);
 const cleared=normalizeDecemberReturnBy({'2026-12-16':null});
 assert.equal(decemberSlotAllowed(slot,'Joensuu',cleared['2026-12-16']),true);
 const extended=normalizeDecemberReturnBy({'2026-12-16':'20:00'});
 assert.equal(decemberSlotAllowed(slot,'Joensuu',extended['2026-12-16']),true);
 assert.equal(decemberSlotAllowed(slot,'Helsinki',null),false);
 assert.equal(decemberSlotAllowed({start_at:'2026-12-16T08:30',end_at:'2026-12-16T09:00'},'Kitee'),true);
 assert.equal(validReturnBy('24:00'),false);
 assert.equal(validReturnBy('14:00'),true);
});
test('only existing New Year night is enabled; other rules and base prices preserved and can be re-enabled',()=>{
 const original={...defaultFare,holidayRules:launchHolidayRules};const next=nightOnlyFare(original);
 assert.ok(validFare(next));assert.equal(next.holidayRules.length,original.holidayRules.length);
 assert.equal(next.holidayRules.filter(r=>r.enabled).length,1);assert.deepEqual(next.km,original.km);
 assert.equal(holidayInfo('2026-12-24T17:30',next),null);
 assert.equal(holidayInfo('2026-12-31T20:00',next),null);
 assert.equal(holidayInfo('2026-12-31T22:00',next).percent,50);
 assert.equal(holidayInfo('2027-01-01T02:00',next),null);
 next.holidayRules[0].enabled=true;assert.equal(holidayInfo('2026-12-24T17:30',next).percent,20);
});

test('one-time calendar migration preserves overlapping intervals, bookings, later dates and owner changes',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 function prepare(query,args=[]){return {bind:(...v)=>prepare(query,v),first:()=>sql.prepare(query).get(...args),run:()=>({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})};}
 const db={prepare,batch:async statements=>{sql.exec('BEGIN');try{const result=statements.map(s=>s.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const put=sql.prepare('INSERT INTO slots(id,start_at,end_at,status,note,created_at) VALUES(?,?,?,?,?,?)');
 put.run('existing','2026-12-02T10:00','2026-12-02T10:30','blocked','owner block','2026-11-30');
 put.run('later','2026-12-24T17:30','2026-12-24T18:00','reserved','owner booking','2026-11-30');
 sql.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at) VALUES('booking','later','home','client','12345','Kitee','address','confirmed','2026-11-30')").run();
 const first=await applyDecember2026(db,'2026-12-01T10:00','2026-12-01T08:00:00Z');
 assert.equal(first.added,263);assert.equal(first.skipped,1);assert.equal(first.tariffChanged,true);
 assert.equal(sql.prepare("SELECT note FROM slots WHERE id='existing'").get().note,'owner block');
 assert.equal(sql.prepare("SELECT status FROM bookings WHERE id='booking'").get().status,'confirmed');
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM slots WHERE start_at>='2026-12-24'").get().n,1);
 const fare=JSON.parse(sql.prepare("SELECT value FROM booking_settings WHERE key='travel_fare'").get().value);
 fare.holidayRules[0].enabled=true;
 sql.prepare("UPDATE booking_settings SET value=? WHERE key='travel_fare'").run(JSON.stringify(fare));
 sql.prepare("DELETE FROM slots WHERE start_at='2026-12-02T10:30'").run();
 const again=await applyDecember2026(db,'2026-12-01T10:00','2026-12-01T09:00:00Z');
 assert.equal(again.added,0);assert.equal(again.tariffChanged,false);
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM slots WHERE start_at='2026-12-02T10:30'").get().n,0);
 assert.equal(JSON.parse(sql.prepare("SELECT value FROM booking_settings WHERE key='travel_fare'").get().value).holidayRules[0].enabled,true);
 sql.close();
});
