import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {showBookingReceipt} from '../docs/booking-receipt.js';
function setup(){
 const dom=new JSDOM('<button id="submit">Send</button>',{url:'https://test.example/'});
 const saved={document:globalThis.document,alert:globalThis.alert};
 globalThis.document=dom.window.document;
 globalThis.alert=()=>{};
 const proto=dom.window.HTMLDialogElement.prototype;
 proto.showModal=function(){this.open=true;};
 proto.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
 return ()=>{globalThis.document=saved.document;globalThis.alert=saved.alert;dom.window.close();};
}
test('festive receipt displays actual details, pending status and safe text',()=>{
 const restore=setup();try{
 const dialog=showBookingReceipt({receipts:[{time:'2026-12-24T17:30',address:'<img onerror=alert(1)>',summary:'100 €'}]},'Домашнее поздравление','Kitee');
 assert.equal(dialog.open,true);assert.match(dialog.textContent,/Заявка принята/);assert.match(dialog.textContent,/24 декабря 2026/);assert.match(dialog.textContent,/17:30/);assert.match(dialog.textContent,/Ожидает согласования/);assert.match(dialog.textContent,/100 €/);
 assert.equal(dialog.querySelectorAll('img').length,1);assert.match(dialog.querySelector('img').src,/pakkasukko-ded-moroz.webp/);assert.equal(dialog.querySelectorAll('a').length,0);
 dialog.querySelector('.receipt-done').click();assert.equal(document.querySelector('dialog'),null);
 }finally{restore();}
});
test('multi-visit receipt preserves payment links and distinct dates',()=>{
 const restore=setup();try{
 const dialog=showBookingReceipt({receipts:[{time:'2026-12-24T17:30',address:'A',paymentUrl:'/api/advance/view?id=1&token=example'},{time:'2026-12-24T18:30',address:'B'}]},'Визит','Kitee');
 assert.equal(dialog.querySelectorAll('.receipt-visit').length,2);assert.match(dialog.textContent,/Ожидает предоплату/);assert.match(dialog.textContent,/18:30/);assert.equal(dialog.querySelector('a').getAttribute('href'),'/api/advance/view?id=1&token=example');
 dialog.querySelector('.receipt-close').click();assert.equal(document.querySelector('dialog'),null);
 }finally{restore();}
});
test('responsive holiday styling and cache versions are wired into the site',()=>{
 const css=readFileSync(new URL('../docs/booking-receipt.css',import.meta.url),'utf8');
 const html=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
 assert.match(css,/@media\(max-width:560px\)/);assert.match(css,/prefers-reduced-motion/);assert.match(html,/booking-receipt\.css\?v=2/);assert.ok(Number(html.match(/app\.js\?v=(\d+)/)?.[1])>=80);
});

test('eligible submitted request announces a future gift, not an already usable coupon',()=>{
 const restore=setup();try{
  const time='2026-12-24T17:30';
  const eligible=showBookingReceipt({receipts:[{time,friendGiftPending:true}]},'Визит','Kitee');
  assert.match(eligible.querySelector('.receipt-gift-pending').textContent,/5 € появится после подтверждения визита/);
  assert.match(eligible.textContent,/Ожидает согласования/);
  assert.doesNotMatch(eligible.textContent,/BONUS-/);
  eligible.close();
  const paid=showBookingReceipt({receipts:[{time,friendGiftPending:false,paymentUrl:'/invoice'}]},'Визит','Kitee');
  assert.equal(paid.querySelector('.receipt-gift-pending'),null);
 }finally{restore();}
});
