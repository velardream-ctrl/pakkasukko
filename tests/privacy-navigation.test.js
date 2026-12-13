import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const origin='https://calendar.test';
const html=(file)=>new JSDOM(readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'),{url:origin+'/'+file});
test('policy opens separately from the account and every booking/contact form',()=>{
 for(const page of ['my-orders.html','index.html','video.html','contact.html','prepayment.html']){
  const dom=html(page);
  const links=[...dom.window.document.querySelectorAll('a[href]')].filter(a=>new URL(a.href).pathname==='/privacy.html');
  assert.ok(links.length,page);
  for(const a of links){
   assert.equal(a.target,'_blank',page);
   assert.ok(a.relList.contains('noopener')&&a.relList.contains('noreferrer'),page);
   assert.equal(a.href,origin+'/privacy.html',page);
  }
  dom.window.close();
 }
});
test('both policy home links lead to the top-level home URL, not a booking section',()=>{
 const dom=html('privacy.html');
 const home=[...dom.window.document.querySelectorAll('main a[href]')].filter(a=>a.textContent.includes('Pakkasukko'));
 assert.equal(home.length,2);
 for(const a of home){assert.equal(a.href,origin+'/');assert.equal(a.hash,'');assert.equal(a.target,'');}
 dom.window.close();
});
