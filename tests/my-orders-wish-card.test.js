import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const html=readFileSync(new URL('../docs/my-orders.html',import.meta.url),'utf8');
const script=readFileSync(new URL('../docs/my-orders.js',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('each approved wish has a single editable card; revisions stay in place, new wishes clear independently',async()=>{
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders',runScripts:'outside-only'});
 const {document,Event}=dom.window;
 const id=crypto.randomUUID(),wishId=crypto.randomUUID(),date='2026-12-13T16:00:00Z';
 const approved='Пожалуйста, начните с тихой песни.', revised='Пожалуйста, начните с тихого рассказа.', next='Подарки будут у входа.';
 const order={id,status:'confirmed',service:'Праздник',start_at:'2026-12-30T18:30',
  notes:[{id:wishId,author:'client',kind:'wish',body:approved,created_at:date}],
  wish_window:{can_edit:true,deadline:'2026-12-29'},
  wish_proposals:[{id:wishId,target_note_id:null,status:'approved',body:approved,created_at:date,reviewed_at:date}]};
 const posted=[];
 let revision=null,blockNew=false;
 dom.window.fetch=async(path,options={})=>{
  if(path.includes('/orders?'))return Response.json({orders:[order],hasMore:false});
  if(path.includes('/order?'))return Response.json({order});
  if(path.endsWith('/add-note')){
   const data=JSON.parse(options.body);posted.push(data);
   if(blockNew&&!data.noteId)return Response.json({error:'Попробуйте ещё раз.'},{status:409});
   const proposal={id:crypto.randomUUID(),target_note_id:data.noteId??null,status:'pending',body:data.body,created_at:'2026-12-13T16:01:00Z'};
   if(data.noteId)revision=proposal;
   order.wish_proposals.unshift(proposal);
   return Response.json({ok:true,status:'pending'},{status:201});
  }
  throw Error(path);
 };
 try{
  dom.window.eval(script);await tick();document.querySelector('.order-row').click();await tick();
  const cards=()=>[...document.querySelectorAll('#notes article')];
  let [card]=cards();
  assert.equal(cards().length,1);assert.match(card.textContent,/Согласовано/);
  assert.equal(card.querySelectorAll('p').length,1);
  assert.equal(card.querySelector('button').textContent,'Редактировать');
  assert.equal(document.querySelector('#wish').value,'');
  card.querySelector('button').click();
  assert.equal(card.querySelector('textarea').value,approved);
  card.querySelector('textarea').value=revised;
  card.querySelector('form').dispatchEvent(new Event('submit',{cancelable:true}));
  await tick();
  [card]=cards();
  assert.deepEqual(posted[0],{id,noteId:wishId,body:revised});
  assert.equal(cards().length,1);
  assert.match(card.textContent,/На согласовании/);assert.equal(card.querySelector('p').textContent,revised);
  assert.equal(card.querySelector('details').open,false);
  assert.equal(card.querySelector('details p').textContent,approved);
  assert.equal(card.querySelector('button'),null);
  const form=document.querySelector('#wishForm'),newField=document.querySelector('#wish');
  newField.value=next;blockNew=true;form.querySelector('button').click();await tick();
  assert.equal(newField.value,next,'failed posts preserve the unsent text');
  blockNew=false;form.querySelector('button').click();await tick();
  assert.equal(newField.value,'','successful new wish clears its field');
  assert.equal(cards().length,2);
  assert.match(cards()[1].textContent,/На согласовании/);
  assert.deepEqual(posted.at(-1),{id,body:next});
  revision.status='approved';revision.reviewed_at='2026-12-13T16:02:00Z';order.notes[0].body=revised;order.notes[0].edited_at=revision.reviewed_at;
  document.querySelector('#back').click();await tick();document.querySelector('.order-row').click();await tick();
  assert.equal(cards().length,2);
  assert.match(cards()[0].textContent,/Согласовано/);
  assert.equal(cards()[0].querySelector('p').textContent,revised);
  assert.equal(cards()[0].querySelector('button').textContent,'Редактировать');
  assert.doesNotMatch(cards()[0].textContent,/тихой песни/);
 }finally{dom.window.close();}
});


test('a redeemed gift changes to a timestamped history message and removes every share control',async()=>{
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders',runScripts:'outside-only'});
 const {document}=dom.window;
 const id=crypto.randomUUID(),date='2026-12-13T16:38:24.020Z';
 const order={id,status:'confirmed',service:'Праздник',start_at:'2026-12-30T18:30',notes:[],
  bonus:{code:'PK-TEST-ONLY-1',expires:'2026-12-31'},friend_gift_pending:false,
  price:{source:'estimate',due_cents:5000},wish_window:{can_edit:true,deadline:'2026-12-29'}};
 dom.window.fetch=async(path)=>{
  if(path.includes('/orders?'))return Response.json({orders:[order],hasMore:false});
  if(path.includes('/order?'))return Response.json({order});
  if(path.includes('/order-price?'))return Response.json({price:order.price,bonus:null,bonus_used_at:date,friend_gift_pending:false});
  throw Error(path);
 };
 try{
  dom.window.eval(script);await tick();document.querySelector('.order-row').click();await tick();
  assert.equal(document.querySelector('#bonusActive').hidden,false);
  assert.match(document.querySelector('#bonusText').value,/PK-TEST-ONLY-1/);
  document.querySelector('#wish').value='Мой незавершённый текст';
  document.querySelector('#refreshPrice').click();await tick();
  assert.equal(document.querySelector('#bonusPanel').hidden,false);
  assert.equal(document.querySelector('#bonusActive').hidden,true);
  assert.equal(document.querySelector('#bonusHeading').textContent,'Промокод использован');
  assert.match(document.querySelector('#bonusExpiry').textContent,/13\.12\.2026.*18:38.*активных промокодов нет/);
  assert.equal(document.querySelector('#bonusText').value,'');
  assert.equal(document.querySelector('#wish').value,'Мой незавершённый текст');
 }finally{dom.window.close();}
});

test('customer receives new messages and approved wishes without losing a focused editor or new draft',async()=>{
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders',runScripts:'outside-only',pretendToBeVisual:true});
 const {document,Event}=dom.window;
 try{
  const id=crypto.randomUUID(),wishId=crypto.randomUUID(),date='2026-12-13T16:00:00Z';
  const ticks=[];dom.window.setInterval=(callback,delay)=>{ticks.push({callback,delay});return ticks.length;};
  let hidden=false;Object.defineProperty(document,'hidden',{get:()=>hidden});
  let communicationReads=0,orderOpens=0;
  let notes=[{id:wishId,author:'client',kind:'wish',body:'Первый вариант.',created_at:date}];
  let wish_proposals=[{id:wishId,target_note_id:null,status:'approved',body:notes[0].body,created_at:date}];
  const wish_window={can_edit:true,deadline:'2026-12-29'};
  const order={id,status:'confirmed',service:'Праздник',start_at:'2026-12-30T18:30',notes,wish_window,wish_proposals};
  dom.window.fetch=async(path,options={})=>{
   assert.equal(options.method,'GET');
   if(path.includes('/orders?'))return Response.json({orders:[order],hasMore:false});
   if(path.includes('/order?')){orderOpens++;return Response.json({order});}
   if(path.includes('/order-communication?')){communicationReads++;return Response.json({notes,wish_proposals,wish_window});}
   if(path.includes('/order-price?'))return Response.json({price:null});
   throw Error(path);
  };
  dom.window.eval(script);await tick();document.querySelector('.order-row').click();await tick();
  const card=document.querySelector('#notes article');
  const draft=document.querySelector('#wish');draft.value='Несохранённое пожелание';
  card.querySelector('button').click();
  const editor=card.querySelector('textarea');editor.value='Несохранённая правка';
  notes=[{...notes[0],body:'Обновлено в другом окне.'},{id:'meeting',author:'owner',kind:'meeting',body:'Подарки оставьте у двери.',created_at:date}];
  wish_proposals=[...wish_proposals,{id:'new',status:'pending',body:'Другое пожелание.',created_at:date}];
  const refresh=ticks.find(x=>x.delay===4000).callback;
  hidden=true;await refresh();await tick();assert.equal(communicationReads,0);
  hidden=false;document.dispatchEvent(new Event('visibilitychange'));await tick();
  assert.equal(communicationReads,1);
  assert.match(document.querySelector('#meetingNotes').textContent,/Подарки оставьте у двери/);
  assert.match(document.querySelector('#notes').textContent,/На согласовании/);
  assert.equal(document.querySelector('#notes article'),card);
  assert.equal(document.activeElement,editor);assert.equal(editor.value,'Несохранённая правка');
  assert.equal(draft.value,'Несохранённое пожелание');
  card.querySelector('form button[type=button]').click();
  draft.focus();await refresh();await tick();
  assert.match(document.querySelector('#notes article').textContent,/Обновлено в другом окне/);
  assert.equal(document.activeElement,draft);assert.equal(draft.value,'Несохранённое пожелание');
  assert.equal(orderOpens,1,'background updates do not reopen the order');
 }finally{dom.window.close();}
});
