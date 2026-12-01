import test from 'node:test';
import assert from 'node:assert/strict';
import {decemberSlots,decemberSlotAllowed,cityEnd} from '../docs/december-availability.js';
import {nightOnlyFare} from '../src/december-2026.js';
import {holidayInfo,defaultFare,validFare} from '../docs/fares.js';
import {launchHolidayRules} from '../src/competitive-tariffs.js';
test('December schedule contains 30-minute slots, no dates after 23 December, and safe city-specific cutoffs',()=>{
 const slots=decemberSlots();assert.ok(slots.length>0);
 assert.equal(slots[0].start_at,'2026-12-02T10:00');assert.equal(slots.at(-1).end_at,'2026-12-23T13:30');
 for(const s of slots){assert.equal((Date.parse(s.end_at+'Z')-Date.parse(s.start_at+'Z'))/60000,30);assert.ok(decemberSlotAllowed(s,'Kitee'));assert.equal(decemberSlotAllowed(s,'Helsinki'),false);}
 const s=(day,start,end)=>({start_at:'2026-12-'+day+'T'+start,end_at:'2026-12-'+day+'T'+end});
 assert.equal(decemberSlotAllowed(s('02','11:00','11:30'),'Савонлинна'),true);
 assert.equal(decemberSlotAllowed(s('02','11:30','12:00'),'Savonlinna'),false);
 assert.equal(decemberSlotAllowed(s('03','12:00','12:30'),'Joensuu'),true);
 assert.equal(decemberSlotAllowed(s('03','12:30','13:00'),'Joensuu'),false);
 assert.equal(decemberSlotAllowed(s('15','18:30','19:00'),'Savonlinna'),true);
 assert.equal(decemberSlotAllowed(s('24','17:30','18:00'),'Helsinki'),true);
 assert.equal(cityEnd('2026-12-21','Kitee'),810);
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
