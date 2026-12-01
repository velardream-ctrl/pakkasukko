import {decemberSlots} from '../docs/december-availability.js';
import {defaultFare,holidayRules,validFare} from '../docs/fares.js';
const marker='owner-december-2026-calendar-v1',tariffMarker='owner-new-year-night-only-2026-v1';
async function existing(db,key){return db.prepare('SELECT value FROM booking_settings WHERE key=?').bind(key).first();}
export function nightOnlyFare(old){
 const rules=holidayRules(old);
 const night=rules.find(r=>r.startDate==='31.12'&&r.endDate==='01.01'&&/ночь/i.test(r.name))||rules.find(r=>r.startDate==='31.12'&&r.endDate==='01.01');
 const next={...old,holidayRules:rules.map(r=>({...r,enabled:r===night}))};
 if(!night)next.holidayRules.push({name:'Новогодняя ночь',startDate:'31.12',startTime:'22:00',endDate:'01.01',endTime:'02:00',percent:50,enabled:true});
 if(!validFare(next))throw Error('Invalid holiday configuration');return next;
}
export async function applyDecember2026(db,nowLocal,stamp){
 let added=0,skipped=0,tariffChanged=false;
 if(!await existing(db,marker)){
  const slots=decemberSlots().filter(s=>s.start_at>nowLocal);
  // Only additive inserts. Existing open, blocked and booked intervals are untouched.
  for(let i=0;i<slots.length;i+=40){
   const result=await db.batch(slots.slice(i,i+40).map(s=>db.prepare("INSERT INTO slots(id,start_at,end_at,status,note,created_at) SELECT ?,?,?,'open',?,? WHERE NOT EXISTS(SELECT 1 FROM slots WHERE start_at<? AND end_at>?)").bind(crypto.randomUUID(),s.start_at,s.end_at,s.note,stamp,s.end_at,s.start_at)));
   added+=result.reduce((sum,r)=>sum+Number(r.meta?.changes||0),0);
  }
  skipped=slots.length-added;
  await db.prepare('INSERT OR IGNORE INTO booking_settings(key,value) VALUES(?,?)').bind(marker,JSON.stringify({added,skipped,stamp})).run();
 }
 if(!await existing(db,tariffMarker)){
  const old=await existing(db,'travel_fare'),next=nightOnlyFare(old?JSON.parse(old.value):defaultFare);
  await db.batch([db.prepare('INSERT INTO booking_settings(key,value) VALUES(?,?)').bind(tariffMarker,JSON.stringify({previous:old?.value||null,stamp})),db.prepare("INSERT INTO booking_settings(key,value) VALUES('travel_fare',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(next))]);
  tariffChanged=true;
 }
 return {ok:true,added,skipped,tariffChanged};
}
