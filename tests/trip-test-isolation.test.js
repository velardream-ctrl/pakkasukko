import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {departureSQL,estimateTripShare,financeTripSharesCTE,ownerTripGroup,tripCandidates} from '../src/trip-cost.js';

test('live, forecast and frozen trip shares isolate test orders, including legacy mixed groups',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  const r1=crypto.randomUUID(),r2=crypto.randomUUID();
  const t1='c74040e4-3b25-4722-9022-20c0bc5e44e6',t2='c0c9cf29-438b-468d-95f4-ce4aa02e38a2';
  for(const [index,id] of [r1,t1,r2,t2].entries()){
   const slot=crypto.randomUUID(),hour=String(index+10);
   sql.prepare("INSERT INTO slots(id,start_at,end_at,status,created_at) VALUES(?,?,?,'open','2026')").run(slot,'2026-12-20T'+hour+':00','2026-12-20T'+hour+':30');
   sql.prepare("INSERT INTO bookings(id,slot_id,status,service,name,phone,city,address,created_at) VALUES(?,?,'confirmed','home','Test','0000000000','Savonlinna','Example','2026')").run(id,slot);
   sql.prepare("INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,'Test')").run(id,JSON.stringify({total:11000,base:8000,travel:3000,tripCost:2500,remote:false,mode:'car'}));
  }
  function prepare(code,args=[]){const stmt=sql.prepare(code);return {bind:(...next)=>prepare(code,next),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}
  const db={prepare};
  const get=async id=>(await tripCandidates(db,id)).candidates.map(row=>row.id);
  const save=(id,group,booking_ids)=>ownerTripGroup({method:'POST'},new URL('https://calendar.test'),db,
   {parse:()=>({id,group,booking_ids}),reply:data=>({status:200,data}),fail:(error,status)=>({error,status})});
  assert.deepEqual(await get(r1),[r1,r2]);assert.deepEqual(await get(t1),[t1,t2]);
  const mixed=await save(r1,null,[r1,t1]);
  assert.equal(mixed.status,409);assert.match(mixed.error,/Тестовые и реальные/);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM trip_group_members').get().n,0);
  assert.equal((await save(t1,null,[t1,t2])).status,200,'same-type test trip remains available');
  assert.equal((await save(r1,null,[r1,r2])).status,200);
  assert.equal((await estimateTripShare(db,r1)).share,1250);
  // A legacy mixed group still cannot reduce a real price or freeze any test slot.
  sql.prepare('UPDATE trip_group_members SET group_id=(SELECT group_id FROM trip_group_members WHERE booking_id=?)').run(r1);
  assert.deepEqual(await get(r1),[r1,r2]);assert.deepEqual(await get(t1),[t1,t2]);
  assert.equal((await estimateTripShare(db,r1)).participants,2);
  assert.equal((await estimateTripShare(db,r1)).share,1250);
  const preview=sql.prepare(financeTripSharesCTE+' SELECT id,share FROM estimated').all();
  assert.equal(preview.length,4);assert.ok(preview.every(row=>row.share===1250));
  sql.prepare(departureSQL).run(r1,crypto.randomUUID(),'2026-12-20');
  const frozen=sql.prepare('SELECT booking_id,participants,share FROM trip_shares').all();
  assert.deepEqual(new Set(frozen.map(row=>row.booking_id)),new Set([r1,r2]));
  assert.ok(frozen.every(row=>row.participants===2&&row.share===1250));
 }finally{sql.close();}
});
