import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {mountAdminNavigation,updateAdminOverview,pageTitles,bookingGroup,applyOrderFilter,orderFilterFromHash,appendSubmittedAt,bookingDisclosure} from '../docs/admin-shell.js';
const html=readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8');
test('admin has one screen visible and preserves original tools and form values on navigation',()=>{
 const dom=new JSDOM(html,{url:'https://test.example/admin#orders'});
 const doc=dom.window.document;
 const nav=mountAdminNavigation(doc,dom.window);
 assert.equal(doc.getElementById('adminPageTitle').textContent,'Заказы');
 const panels=()=>[...doc.querySelectorAll('[data-admin-page]')].filter(p=>!p.hidden).map(p=>p.dataset.adminPage);
 assert.deepEqual(panels(),['orders']);
 const ids=[...doc.querySelectorAll('[id]')].map(e=>e.id);assert.equal(ids.length,new Set(ids).size);
 for(const id of ['slotForm','bookingList','videoOrderList','invoiceList','sellerForm','giftCodes','giftWorkshopForm','musicForm','distanceForm','fareForm','holidayForm','prepaymentForm','performanceForm','bookingSettingsPanel','messageList'])assert.ok(doc.getElementById(id),id);
 const field=doc.getElementById('slotForm').elements.note;field.value='draft';
 for(const key of Object.keys(pageTitles)){dom.window.history.replaceState(null,'','#'+key);nav.showCurrent();assert.deepEqual(panels(),[key]);}
 assert.equal(field.value,'draft');
 dom.window.history.replaceState(null,'','#invoiceJournal');nav.showCurrent();assert.deepEqual(panels(),['finance']);
 dom.window.close();
});
test('overview counts only available times, active bookings and unread messages',()=>{
 const dom=new JSDOM(html);const d=dom.window.document;
 const values=updateAdminOverview(d,{bookings:[{slot_id:'x',status:'pending'},{slot_id:'y',status:'confirmed'},{slot_id:'z',status:'pending',final_status:'cancelled'}],slots:[{id:'x',status:'open',start_at:'2099-12-24T17:30'},{id:'z',status:'open',start_at:'2099-12-24T18:00'},{id:'old',status:'open',start_at:'2000-01-01T10:00'}],messages:[{status:'unread'},{status:'read'}]});
 assert.deepEqual(values,{pending:1,confirmed:1,free:1,unread:1});
 assert.equal(d.getElementById('metric-free').textContent,'1');assert.equal(d.querySelector('[data-admin-count=orders]').hidden,false);
 dom.window.close();
});

test('overview cards open distinct order filters, preserving order controls and drafts',()=>{
 const dom=new JSDOM(html,{url:'https://test.example/admin#overview'});const d=dom.window.document;
 const nav=mountAdminNavigation(d,dom.window);
 assert.equal(d.getElementById('metric-pending').closest('a').getAttribute('href'),'#orders/pending');
 assert.equal(d.getElementById('metric-confirmed').closest('a').getAttribute('href'),'#orders/confirmed');
 const rows=[{id:'p',status:'pending'},{id:'c',status:'confirmed'},{id:'a',status:'confirmed',final_status:'completed'},{id:'d',status:'declined'},{id:'t',status:'declined',trashed_at:'2026-12-13'}];
 for(const row of rows){const card=d.createElement('article');card.id=row.id;card.dataset.bookingGroup=bookingGroup(row);const input=d.createElement('input');card.append(input);d.getElementById('bookingList').append(card);}
 const visible=()=>[...d.querySelectorAll('#bookingList article')].filter(a=>!a.hidden).map(a=>a.id);
 const go=hash=>{dom.window.history.replaceState(null,'',hash);nav.showCurrent();};
 d.querySelector('#p input').value='draft';
 go('#orders/pending');assert.deepEqual(visible(),['p']);assert.equal(d.getElementById('adminPageTitle').textContent,'Ожидают согласования');
 assert.equal(d.getElementById('videoOrdersPanel').hidden,true);
 go('#orders/confirmed');assert.deepEqual(visible(),['c']);assert.equal(d.getElementById('adminPageTitle').textContent,'Подтверждённые заказы');
 go('#orders/completed');assert.deepEqual(visible(),['a']);
 go('#orders/history');assert.deepEqual(visible(),['d']);
 go('#orders/trash');assert.deepEqual(visible(),['t']);
 go('#orders');assert.deepEqual(visible(),['p','c']);assert.equal(d.getElementById('videoOrdersPanel').hidden,false);assert.equal(d.querySelector('#p input').value,'draft');
 d.getElementById('p').remove();go('#orders/pending');assert.equal(d.getElementById('bookingEmpty').hidden,false);assert.match(d.getElementById('bookingEmpty').textContent,/Нет заявок/);
 dom.window.close();
});

test('new messages metric opens unread messages only',()=>{
 const dom=new JSDOM(html,{url:'https://test.example/admin'});const d=dom.window.document;const nav=mountAdminNavigation(d,dom.window);
 for(const status of ['read','unread']){const card=d.createElement('article');card.dataset.messageStatus=status;d.getElementById('messageList').append(card);}
 dom.window.history.replaceState(null,'',d.getElementById('metric-unread').closest('a').getAttribute('href'));nav.showCurrent();
 assert.deepEqual([...d.querySelectorAll('#messageList article')].filter(a=>!a.hidden).map(a=>a.dataset.messageStatus),['unread']);
 dom.window.history.replaceState(null,'','#messages');nav.showCurrent();assert.equal([...d.querySelectorAll('#messageList article')].filter(a=>!a.hidden).length,2);dom.window.close();
});

test('video orders appear in matching filters and count toward approval',()=>{
 const dom=new JSDOM(html,{url:'https://test.example/admin#orders/pending'});
 const doc=dom.window.document;
 const orders=['pending','confirmed','completed','declined','cancelled'].map(status=>({status}));
 for(const {status} of orders){
  const card=doc.createElement('article');
  card.id='video-'+status;
  card.dataset.videoOrderGroup=['pending','confirmed','completed'].includes(status)?status:'history';
  doc.getElementById('videoOrderList').append(card);
 }
 const panel=doc.getElementById('videoOrdersPanel');
 const visible=()=>[...panel.querySelectorAll('article')].filter(card=>!card.hidden).map(card=>card.id);
 assert.equal(applyOrderFilter(doc,'pending'),1);
 assert.deepEqual(visible(),['video-pending']);
 assert.equal(panel.hidden,false);
 assert.equal(doc.getElementById('bookingEmpty').hidden,true);
 applyOrderFilter(doc,'confirmed');
 assert.deepEqual(visible(),['video-confirmed']);
 applyOrderFilter(doc,'history');
 assert.deepEqual(visible(),['video-declined','video-cancelled']);
 applyOrderFilter(doc,'completed');
 assert.deepEqual(visible(),['video-completed']);
 applyOrderFilter(doc,'all');
 assert.deepEqual(visible(),['video-pending','video-confirmed']);
 const state={bookings:[],videoOrders:orders};
 assert.deepEqual(updateAdminOverview(doc,state),{pending:1,confirmed:1,free:0,unread:0});
 assert.equal(doc.querySelector('[data-admin-count=orders]').textContent,'1');
 orders[0].status='confirmed';
 assert.deepEqual(updateAdminOverview(doc,state),{pending:0,confirmed:2,free:0,unread:0});
 assert.equal(doc.querySelector('[data-admin-count=orders]').hidden,true);
 dom.window.close();
});

test('order cards show the original submission instant in Finnish local time',()=>{
 const dom=new JSDOM('<article></article>');
 const card=dom.window.document.querySelector('article');
 const cases=[
  ['2026-12-03T22:01:02.321Z','04.12.2026','00:01:02'],
  ['2026-07-03T21:01:02.321Z','04.07.2026','00:01:02']
 ];
 for(const [stamp,day,time] of cases){
  appendSubmittedAt(card,stamp);
  const node=card.lastElementChild.querySelector('time');
  assert.equal(node.dateTime,stamp);
  assert.ok(node.textContent.includes(day));
  assert.ok(node.textContent.includes(time));
 }
 dom.window.close();
});

test('email confirmation sits beside the visit status and uses explicit red and green labels',async()=>{
 const {appendBookingEmailStatus}=await import('../docs/admin-shell.js');
 const dom=new JSDOM('<div class="booking-header-status"><span>Ожидает</span></div>');
 const box=dom.window.document.querySelector('div');
 const missing=appendBookingEmailStatus(box,null);
 assert.equal(missing,null);
 const pending=appendBookingEmailStatus(box,'verify');
 assert.equal(pending.classList.contains('email-unverified'),true);
 assert.match(pending.textContent,/ещё не подтвердил заявку по email/);
 pending.remove();
 const accepted=appendBookingEmailStatus(box,'confirmed');
 assert.equal(accepted.classList.contains('email-verified'),true);
 assert.equal(accepted.textContent,'Клиент подтвердил заявку по email');
 assert.deepEqual([...box.children].map(c=>c.textContent),['Ожидает','Клиент подтвердил заявку по email']);
 dom.window.close();
});


test('holiday orders start collapsed, show the essential summary and keep actions inside',()=>{
 const dom=new JSDOM(html,{url:'https://test.example/admin#orders'});
 const d=dom.window.document;
 const sample={name:'Илья',service:'Праздник дома',status:'confirmed',receipt_stage:'verify'};
 const {card,body}=bookingDisclosure(d,sample,'30 декабря, 18:30—19:00');
 const action=d.createElement('button');action.textContent='Подробности';body.append(action);
 d.getElementById('bookingList').append(card);
 assert.equal(card.tagName,'DETAILS');
 assert.equal(card.hasAttribute('open'),false);
 assert.equal(card.dataset.bookingGroup,'confirmed');
 const summary=card.firstElementChild;
 assert.equal(summary.tagName,'SUMMARY');
 assert.match(summary.textContent,/Илья · Праздник дома/);
 assert.match(summary.textContent,/30 декабря, 18:30—19:00/);
 assert.match(summary.textContent,/Подтверждено/);
 assert.match(summary.textContent,/Клиент ещё не подтвердил заявку по email/);
 assert.equal(summary.querySelector('button'),null);
 summary.click();
 assert.equal(card.open,true);
 assert.equal(body.firstChild,action);
 assert.equal(bookingDisclosure(d,sample,'19:00',card.open).card.open,true);
 summary.click();
 assert.equal(card.open,false);
 dom.window.close();
});

test('section heading, update buttons and status remain within the sticky region',()=>{
 const dom=new JSDOM(html,{url:'https://test.example/admin#orders/confirmed'});
 const d=dom.window.document;
 mountAdminNavigation(d,dom.window);
 for(const id of ['adminPageTitle','adminRefresh','adminUpdate','adminUpdateStatus'])assert.ok(d.getElementById(id).closest('.admin-workspace-sticky'));
 assert.equal(d.getElementById('adminPageTitle').textContent,'Подтверждённые заказы');
 assert.ok(d.getElementById('bookingList').closest('.admin-page'));
 assert.equal(d.getElementById('bookingList').closest('.admin-workspace-sticky'),null);
 dom.window.close();
});

test('a marked visit displays an explicit test badge without changing its ordinary status',()=>{
 const dom=new JSDOM('<div></div>');const doc=dom.window.document;
 try{
  const {card}=bookingDisclosure(doc,{name:'Илья',service:'Дед Мороз',status:'confirmed',is_test:1},'Дата',false);
  assert.match(card.querySelector('summary').textContent,/Подтверждено/);
  assert.equal(card.querySelector('.order-test-badge').textContent,'Тестовый заказ');
  assert.equal(card.dataset.bookingGroup,'confirmed');
 }finally{dom.window.close();}
});

test('order preparation hides editable details until explicitly opened and saves the same values',async()=>{
 const dom=new JSDOM('<div id="order"></div>'),doc=dom.window.document;
 const item=doc.getElementById('order');
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;};
 const textBlock=(parent,tag,text)=>parent.appendChild(el(tag,text));
 const button=(parent,title,fn)=>{const n=parent.appendChild(el('button',title));n.onclick=fn;};
 const source=readFileSync(new URL('../docs/admin.js',import.meta.url),'utf8');
 const start=source.indexOf('  const preparation=el('),end=source.indexOf('  if(v.final_status||v.status',start);
 assert.ok(start>=0&&end>start);
 const calls=[],v={id:'example',status:'confirmed',quote_summary:'estimate',start_at:'2026-12-30T16:30:00',end_at:'2026-12-30T17:00:00',notes:'initial'};
 let reloaded=0;
 new Function('item','v','el','textBlock','appendSubmittedAt','appendTestOrderToggle','request','reload','button',source.slice(start,end))(
  item,v,el,textBlock,()=>{},()=>{},async(...args)=>{calls.push(args);},async()=>{reloaded++;},button);
 const disclosure=item.querySelector('details');
 assert.equal(disclosure.open,false);
 assert.equal(item.querySelector(':scope > label'),null);
 for(const title of ['Дополнительная договорённость','Минуты интервала','Заметки']){
  assert.ok([...disclosure.querySelectorAll('label')].some(label=>label.textContent===title),title);
 }
 assert.equal(disclosure.querySelector('summary').textContent,'✎ Редактировать заказ · подготовка праздника');
 disclosure.querySelector('summary').click();
 assert.equal(disclosure.open,true);
 const save=[...disclosure.querySelectorAll('button')].find(n=>n.textContent==='Сохранить детали');
 await save.onclick();
 assert.deepEqual(calls,[['/api/admin/bookings/details','POST',{id:'example',price:'',minutes:'30',notes:'initial'}]]);
 assert.equal(reloaded,1);
 disclosure.querySelector('summary').click();
 assert.equal(disclosure.open,false);
 dom.window.close();
});
