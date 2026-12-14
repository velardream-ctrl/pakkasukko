import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {requestEmail} from '../src/request-email.js';
const markup=readFileSync(new URL('../docs/confirm-request.html',import.meta.url),'utf8');
const code=readFileSync(new URL('../docs/confirm-request.js',import.meta.url),'utf8');

test('branded confirmation page leaves the design preview inert',()=>{
 let called=0;
 const {window}=new JSDOM(markup,{url:'https://example.test/confirm-request#preview',runScripts:'outside-only'});
 window.fetch=()=>{called++;};
 window.eval(code);
 assert.match(window.document.querySelector('.masthead img').src,/pakkasukko-medallion.png/);
 const action=window.document.getElementById('confirm-action');
 assert.equal(action.disabled,true);
 action.click();
 assert.equal(called,0);
 assert.match(window.document.getElementById('confirm-status').textContent,/для проверки оформления/);
 window.close();
});
test('a real link calls the endpoint once and displays a separate success state',async()=>{
 const token='test-token-value';
 const {window}=new JSDOM(markup,{url:'https://example.test/confirm-request#'+token,runScripts:'outside-only'});
 let called=0;
 window.fetch=async (url,options)=>{
  called++;
  assert.equal(url,'/api/confirm-request');assert.equal(options.method,'POST');
  assert.deepEqual(JSON.parse(options.body),{token});
  return {ok:true,json:async()=>({ok:true})};
 };
 window.eval(code);
 assert.equal(window.location.hash,'');
 const action=window.document.getElementById('confirm-action');
 assert.equal(action.disabled,false);
 await action.onclick();
 assert.equal(called,1);
 assert.equal(action.hidden,true);
 assert.equal(window.document.getElementById('confirm-title').textContent,'Ваш email подтверждён');
 assert.match(window.document.getElementById('confirm-status').textContent,/не меняет статус визита или оплаты/);
 assert.match(window.document.getElementById('confirm-status').textContent,/нажмите кнопку ещё раз/);
 assert.equal(window.document.getElementById('open-my-orders').hidden,false);
 window.close();
});
test('verification email preserves the paper and links while using a booking-specific subject',()=>{
 const first=requestEmail('verify','Семейная программа','https://example.test/confirm','light','ABC12345');
 assert.match(first.subject,/ABC12345/);
 assert.match(first.html,/pakkasukko-medallion.png/);
 assert.match(first.html,/Да, это моя заявка/);
 assert.match(first.text,/https:\/\/example.test\/confirm/);
});
