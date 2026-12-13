import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {appendBookingPrice,appendTripGroup} from '../docs/booking-price-admin.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('owner sees compact controls for the customer total and chooses trip by exact addresses',async()=>{
 const dom=new JSDOM('<article></article>'),{document,Event}=dom.window;
 const open=panel=>{panel.open=true;panel.dispatchEvent(new Event('toggle'));};
 dom.window.confirm=()=>true;
 const card=document.querySelector('article'),calls=[];
 const current=crypto.randomUUID(),other=crypto.randomUUID(),revision=crypto.randomUUID();
 const price={total_cents:12984,due_cents:12984,prepaid_cents:0,source:'estimate',trip_may_change:false,manual_cents:null,editable:true};
 const rows=[{id:current,name:'Тест 1',address:'Адрес А',start_at:'2026-12-30T18:30',linked:1},
  {id:other,name:'Тест 2',address:'Адрес Б',start_at:'2026-12-30T19:00',linked:0}];
 const request=async(path,method,payload)=>{
  calls.push({path,method,payload});
  if(path.includes('trip-group'))return method?{group:revision,candidates:rows.map(x=>({...x,linked:1}))}:{group:null,candidates:rows};
  return {price:method?{...price,source:'manual',total_cents:11994,due_cents:11994,manual_cents:11994}:price};
 };
 const b={id:current,email:'client@example.test',status:'confirmed',city:'Savonlinna',quote_snapshot:JSON.stringify({mode:'car',travel:4984})};
 appendBookingPrice(card,b,request);appendTripGroup(card,b,request);
 const [ownerPrice,group]=document.querySelectorAll('details');
 open(ownerPrice);open(group);await tick();
 assert.match(ownerPrice.textContent,/129,84/);assert.match(group.textContent,/Адрес Б/);
 const field=ownerPrice.querySelector('input');field.value='119,94';
 ownerPrice.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}));await tick();
 assert.deepEqual(calls.find(c=>c.method==='POST').payload,{id:current,total_cents:11994});
 assert.match(ownerPrice.textContent,/119,94.*согласовано вручную/);
 const options=group.querySelectorAll('input');
 assert.ok(options[0].checked&&options[0].disabled);assert.equal(options[1].checked,false);
 options[1].checked=true;group.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}));await tick();
 assert.deepEqual(calls.filter(c=>c.method==='POST').at(-1).payload,{id:current,group:null,booking_ids:[current,other]});
 assert.match(group.textContent,/заказов: 2/);assert.match(group.textContent,/Стоимость дороги пересчитана/);
 dom.window.close();
});

test('customer sees new amount without clearing a wish in progress',async()=>{
 const html=readFileSync(new URL('../docs/my-orders.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../docs/my-orders.js',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders',runScripts:'outside-only'});
 const {document}=dom.window,id=crypto.randomUUID();
 const price={total_cents:12984,due_cents:12984,prepaid_cents:0,source:'estimate',trip_may_change:false};
 const order={id,service:'Праздник',status:'confirmed',start_at:'2026-12-30T18:30',notes:[],wish_window:{can_edit:true,deadline:'2026-12-29'},price};
 let reads=0;
 dom.window.fetch=async(path)=>{
  if(path.includes('/orders?'))return Response.json({orders:[order],hasMore:false});
  if(path.includes('/order?'))return Response.json({order});
  if(path.includes('/order-price?')){reads++;return Response.json({price:{...price,total_cents:10492,due_cents:10492,trip_may_change:true}});}
  throw Error(path);
 };
 dom.window.eval(js);await tick();document.querySelector('.order-row').click();await tick();
 assert.match(document.querySelector('#priceValue').textContent,/129,84/);
 const wish=document.querySelector('#wish');wish.value='Текст пока не отправлен';
 document.querySelector('#refreshPrice').click();await tick();
 assert.equal(reads,1);
 assert.match(document.querySelector('#priceValue').textContent,/104,92/);
 assert.equal(wish.value,'Текст пока не отправлен');
 dom.window.close();
});
