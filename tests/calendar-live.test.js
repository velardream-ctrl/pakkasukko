import test from 'node:test';
import assert from 'node:assert/strict';
import {CalendarLive,calendarMutation,notifyCalendar,connectCalendar} from '../src/calendar-live.js';
import {readFileSync} from 'node:fs';
test('calendar hub broadcasts only invalidation, including to multiple clients',async()=>{
 const events=[];const hub=new CalendarLive({getWebSockets:()=>[{send:x=>events.push(x)},{send:x=>events.push(x)}]});
 const result=await hub.fetch(new Request('https://calendar.internal/invalidate',{method:'POST'}));
 assert.equal(result.status,204);assert.deepEqual(events,['calendar-changed','calendar-changed']);
 assert.equal((await hub.fetch(new Request('https://calendar.internal/invalidate'))).status,404);
});
test('successful calendar mutations can signal the hub; external requests cannot publish',async()=>{
 for(const path of ['/api/bookings','/api/admin/bookings/status','/api/admin/bookings/move','/api/admin/slots/edit','/api/admin/prepayments/paid','/api/stripe/webhook'])assert.equal(calendarMutation(path),true);
 assert.equal(calendarMutation('/api/admin/messages/read'),false);
 const signals=[];const env={CALENDAR_LIVE:{idFromName:x=>x,get:()=>({fetch:async(...a)=>{signals.push(a);return new Response(null,{status:204});}})}};
 await notifyCalendar(env);assert.equal(signals[0][0],'https://calendar.internal/invalidate');
 assert.equal((await connectCalendar(new Request('https://site.test/api/calendar/live',{headers:{Origin:'https://other.test',Upgrade:'websocket'}}),env)).status,403);
 assert.equal((await connectCalendar(new Request('https://site.test/api/calendar/live'),env)).status,426);
 const client=readFileSync(new URL('../docs/app.js',import.meta.url),'utf8');
 assert.match(client,/new WebSocket\(endpoint\)/);assert.match(client,/calendar-changed.*refreshSlots/);assert.match(client,/setInterval\(refreshSlots,5000\)/);
});
