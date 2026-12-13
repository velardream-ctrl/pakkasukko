import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {renderVideoOrders} from '../docs/video-admin.js';

test('video lists use the main service heading and fold order details until opened',async()=>{
 const html=readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8');
 const dom=new JSDOM(html);
 const doc=dom.window.document;
 try{
  const panel=doc.getElementById('videoOrdersPanel'),box=doc.getElementById('videoOrderList');
  assert.equal(panel.querySelector('h2').textContent,'Видеопоздравления и другие услуги');
  assert.equal(panel.querySelector('p strong').textContent,'Заказы по дате получения');
  const base={id:'sample1',status:'confirmed',name:'Тест',service:'Видеопоздравление',delivery_date:'2026-12-12',email:'private@example.test',notes:'',message:'Личные пожелания'};
  let orders=[base];
  const request=async path=>{assert.equal(path,'/api/admin/video-orders');return {orders};};
  await renderVideoOrders(box,request,()=>{});
  const first=box.firstElementChild,summary=first.querySelector('summary');
  assert.equal(first.tagName,'DETAILS');assert.equal(first.open,false);
  assert.match(summary.textContent,/Тест.*Видеопоздравление.*12\.12\.2026.*В работе/);
  assert.doesNotMatch(summary.textContent,/private@example.test|Личные пожелания/);
  assert.match(first.querySelector('.booking-disclosure-body').textContent,/Личные пожелания/);
  first.open=true;
  const note=first.querySelector('textarea');note.value='мой черновик';
  orders=[base,{...base,id:'sample2',status:'completed',name:'Второй'}];
  await renderVideoOrders(box,request,()=>{});
  assert.equal(box.firstElementChild,first);
  assert.equal(first.open,true);assert.equal(note.value,'мой черновик');
  assert.equal(box.lastElementChild.open,false);assert.equal(box.lastElementChild.dataset.videoOrderGroup,'completed');
 }finally{dom.window.close();}
});
