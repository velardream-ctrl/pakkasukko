import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {mountAdminNavigation,updateAdminOverview,pageTitles} from '../docs/admin-shell.js';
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
