import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {appendCustomerNotes} from '../docs/customer-notes-admin.js';
import worker from '../src/worker.js';
import {wishWindow} from '../src/customer-wishes.js';
const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');

function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 function stmt(text,args=[]){
  const q=sql.prepare(text);
  return {bind:(...params)=>stmt(text,params),first:()=>q.get(...args),
   all:()=>({results:q.all(...args)}),run:()=>({meta:q.run(...args)})};
 }
 const db={prepare:stmt,batch(entries){sql.exec('BEGIN');try{const results=entries.map(e=>e.run());sql.exec('COMMIT');return results;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const seed=({email,minute,verified=false,confirmed=false,group=null})=>{
  const slot=crypto.randomUUID(),id=crypto.randomUUID();
  const actualHour=String(18+Number(minute)).padStart(2,'0');
  sql.prepare("INSERT INTO slots(id,start_at,end_at,created_at,status) VALUES(?,?,?,?,'open')").run(slot,'2099-12-30T'+actualHour+':00','2099-12-30T'+actualHour+':30','2026-12-13');
  sql.prepare('INSERT INTO bookings(id,slot_id,service,name,phone,email,city,address,message,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
   .run(id,slot,'Сказка для всей семьи','Тест','0000000000',email,'Kitee','Тестовый дом','Ребёнок, 8 лет\nПесня про ёлочку.',confirmed?'confirmed':'pending','2026-12-13T10:'+minute);
  sql.prepare('INSERT INTO booking_details(booking_id,notes) VALUES(?,?)').run(id,'НЕ ПОКАЗЫВАТЬ: внутренняя заметка');
  sql.prepare('INSERT INTO booking_program(booking_id,guest_names,program_notes) VALUES(?,?,?)').run(id,'Админские имена','Скрытый реквизит');
  sql.prepare('INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,?)').run(id,JSON.stringify({durationMinutes:30,performerCast:'duo',groupId:group,prepayment:{internal:'private'}}),'Скрытый расчёт');
  sql.prepare('INSERT INTO portal_original_times VALUES(?,?,?)').run(id,'2099-12-30T17:'+minute,'2099-12-30T18:'+minute);
  if(verified)sql.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'confirmed','home',0)").run(id);
  return id;
 };
 const env={DB:db,SESSION_SECRET:'test-portal-secret'.repeat(4),ADMIN_PASSWORD:'test-only-password',OWNER_EMAIL:'santa@example.test',RESEND_API_KEY:'synthetic',FROM_EMAIL:'santa@example.test'};
 const origin='https://calendar.test';
 async function req(path,body,cookie='',ip='192.0.2.1',method=body===undefined?'GET':'POST',requestOrigin=origin){
  const pending=[];
  const response=await worker.fetch(new Request(origin+'/api/'+path,{method,
   headers:{Origin:requestOrigin,Cookie:cookie,'CF-Connecting-IP':ip},
   body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil:job=>pending.push(job)});
  await Promise.all(pending);return response;
 }
 return {db,sql,seed,req,env};
}
const cookie=r=>r.headers.get('Set-Cookie')?.split(';')[0];
const takeToken=mail=>mail.text.match(/\/my-orders#([a-f0-9]{64})/)?.[1];

test('one-use sign-in isolates email identities and owner can correct own notes without changing customer wishes',async()=>{
 const {sql,seed,req,env}=fixture();
 const a=seed({email:'Alice@example.test',minute:'00',verified:true,group:'server-group-a'});
 const sibling=seed({email:'alice@example.test',minute:'01',group:'server-group-a'});
 const b=seed({email:'bob@example.test',minute:'02',verified:true});
 const unseen=seed({email:'alice@example.test',minute:'03'});
 const delivered=[];const old=globalThis.fetch;
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');delivered.push(JSON.parse(options.body));return Response.json({id:'synthetic'});
 };
 try{
  assert.equal((await req('customer/orders')).status,401);
  assert.deepEqual(await (await req('customer/request-link',{email:'unrelated@example.test'})).json(),{ok:true});
  assert.equal(delivered.length,0);
  assert.deepEqual(await (await req('customer/request-link',{email:' Alice@example.test '})).json(),{ok:true});
  assert.equal(delivered.length,1);assert.deepEqual(delivered[0].to,['alice@example.test']);
  const token=takeToken(delivered[0]);assert.ok(token);
  const successful=await req('customer/redeem',{token});assert.equal(successful.status,200);
  assert.match(successful.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict/);
  const alice=cookie(successful);
  assert.equal((await req('customer/redeem',{token})).status,400);
  const cards=(await (await req('customer/orders',undefined,alice)).json()).orders;
  assert.deepEqual(new Set(cards.map(row=>row.id)),new Set([a,sibling]));
  assert.equal((await req('customer/order?id='+b,undefined,alice)).status,404);
  assert.equal((await req('customer/order-price?id='+b,undefined,alice)).status,404);
  assert.equal((await req('customer/order-price?id='+a)).status,401);
  assert.equal((await req('admin/bookings/customer-price',{id:a,total_cents:12984},alice)).status,401);
  sql.prepare("UPDATE booking_quotes SET snapshot=json_set(snapshot,'$.total',12984,'$.base',8000,'$.travel',4984) WHERE booking_id=?").run(a);
  const ownPrice=await req('customer/order-price?id='+a,undefined,alice);
  assert.equal(ownPrice.status,200);
  assert.deepEqual((await ownPrice.json()).price,{total_cents:12984,due_cents:12984,prepaid_cents:0,source:'estimate',trip_may_change:false});

  assert.equal((await req('customer/order?id='+unseen,undefined,alice)).status,404);
  assert.equal((await req('customer/add-note',{id:b,body:'Другой заказ'},alice)).status,404);
  const admin=cookie(await req('admin/login',{password:env.ADMIN_PASSWORD}));
  const posted=await req('customer/add-note',{id:a,body:'Можно в 18:30.',author:'owner',kind:'meeting'},alice);
  assert.equal(posted.status,201);
  assert.equal((await req('admin/bookings/customer-notes',{id:a,body:'Время согласуем ближе к дате.',kind:'update'})).status,401);
  assert.equal((await req('admin/bookings/customer-notes',{id:a,body:'Время согласуем ближе к дате.',kind:'update'},admin)).status,201);
  assert.equal((await req('admin/bookings/customer-notes',{id:a,body:'Подарки после звонка.',kind:'meeting'},admin)).status,201);
  const order=(await (await req('customer/order?id='+a,undefined,alice)).json()).order;
  const livePath='customer/order-communication?id=';
  assert.equal((await req(livePath+a)).status,401);
  assert.equal((await req(livePath+b,undefined,alice)).status,404);
  sql.prepare("UPDATE portal_order_opened SET opened_at='2026-01-01T10:00:00Z' WHERE booking_id=?").run(a);
  const poll=await req(livePath+a,undefined,alice);
  assert.equal(poll.status,200);
  const live=await poll.json();
  assert.equal(live.wish_proposals[0].body,'Можно в 18:30.');
  assert.equal(live.notes.length,2);
  assert.equal(Object.hasOwn(live,'address'),false);
  assert.equal(sql.prepare('SELECT opened_at FROM portal_order_opened WHERE booking_id=?').get(a).opened_at,'2026-01-01T10:00:00Z');
  assert.equal(order.message,'Ребёнок, 8 лет\nПесня про ёлочку.');
  assert.equal(order.requested_start,'2099-12-30T17:00');assert.equal(order.start_at,'2099-12-30T18:00');
  assert.equal(order.cast,'Дед Мороз и Снегурочка');assert.equal(order.duration_minutes,30);
  assert.equal(order.notes.length,2);
  assert.deepEqual(order.wish_proposals.map(p=>[p.body,p.status]),[['Можно в 18:30.','pending']]);
  const firstWish=order.wish_proposals[0];
  const decide=(proposalId,decision,auth=admin,id=a)=>req('admin/bookings/customer-notes',{id,action:'review-wish',proposalId,decision},auth);
  assert.equal((await decide(firstWish.id,'approved',alice)).status,401);
  assert.equal((await decide(firstWish.id,'approved',admin,b)).status,409);
  const dashboardResponse=await req('admin/dashboard',undefined,admin);
  assert.equal(dashboardResponse.status,200);
  const dashboard=(await dashboardResponse.json()).bookings;
  assert.equal(dashboard.find(row=>row.id===a).customer_pending_wish_count,1);
  assert.equal((await decide(firstWish.id,'approved')).status,200);
  assert.equal((await decide(firstWish.id,'declined')).status,409);
  const agreed=(await (await req('customer/order?id='+a,undefined,alice)).json()).order;
  assert.equal(agreed.notes.length,3);
  assert.equal(agreed.notes.find(x=>x.body==='Можно в 18:30.').author,'client');
  assert.equal(agreed.notes.find(x=>x.body==='Можно в 18:30.').kind,'wish');
  assert.doesNotMatch(JSON.stringify(order),/Скрытый|Админские|private|НЕ ПОКАЗЫВАТЬ/);
  assert.equal((await req('customer/order?id='+a,{message:'замена'},alice)).status,404);
  assert.throws(()=>sql.exec("UPDATE portal_order_notes SET body='перезапись'"),/append-only/);
  const ownerInfo=await (await req('admin/bookings/customer-notes?id='+a,undefined,admin)).json();
  assert.ok(ownerInfo.activity.signed_in_at);
  assert.ok(ownerInfo.activity.opened_at);
  const back=ownerInfo.notes;
  assert.equal(back.length,3);
  const own=back.find(x=>x.kind==='update'), wish=back.find(x=>x.kind==='wish');
  assert.equal(own.acknowledged_at,null);
  assert.equal(own.mail_state,'sent');
  const ack=(noteId,version,id=a,auth=alice)=>req('customer/acknowledge-note',{id,noteId,version},auth);
  assert.equal((await ack(own.id,own.version,b)).status,409);
  assert.equal((await ack(wish.id,0)).status,409);
  assert.equal((await ack(own.id,own.version,a,'')).status,401);
  assert.equal((await ack(own.id,own.version)).status,200);
  const marked=await (await req('admin/bookings/customer-notes?id='+a,undefined,admin)).json();
  assert.ok(marked.notes.find(x=>x.id===own.id).acknowledged_at);
  const edit={id:a,noteId:own.id,version:own.version,body:'Окончательное время согласуем по телефону.'};
  const patch=(data,auth,requestOrigin)=>req('admin/bookings/customer-notes',data,auth,'192.0.2.1','PATCH',requestOrigin);
  assert.equal((await patch(edit,alice)).status,401);
  assert.equal((await patch(edit,admin,'https://different.test')).status,403);
  assert.equal((await patch({...edit,id:b},admin)).status,404);
  assert.equal((await patch({...edit,noteId:wish.id},admin)).status,404);
  assert.equal((await patch({...edit,body:' '},admin)).status,400);
  assert.equal((await patch({...edit,body:'А'.repeat(2001)},admin)).status,400);
  const changed=await patch(edit,admin);
  assert.equal(changed.status,200);
  const saved=(await changed.json()).notes.find(x=>x.id===own.id);
  assert.equal(saved.body,edit.body);assert.ok(saved.edited_at);assert.ok(saved.version>0);
  assert.equal(saved.created_at,own.created_at);assert.equal(saved.kind,own.kind);
  assert.equal((await patch({...edit,body:'Устаревший текст'},admin)).status,409);
  const current=(await (await req('customer/order?id='+a,undefined,alice)).json()).order.notes;
  assert.equal(current.length,3);assert.equal(current.find(x=>x.id===own.id).body,edit.body);
  assert.equal(current.find(x=>x.id===wish.id).body,wish.body);
  const visible=current.find(x=>x.id===own.id);
  assert.equal(visible.version,saved.version);
  assert.equal(visible.acknowledged_at,null,'new text requires a fresh acknowledgement');
  assert.equal(Object.hasOwn(visible,'mail_state'),false);
  assert.equal((await ack(own.id,own.version)).status,409);
  assert.equal((await ack(own.id,saved.version)).status,200);
  assert.doesNotMatch(JSON.stringify(current),/Время согласуем ближе к дате/);
  assert.equal(sql.prepare('SELECT body FROM portal_order_notes WHERE id=?').get(own.id).body,own.body);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM portal_note_revisions').get().n,1);
  assert.throws(()=>sql.prepare("INSERT INTO portal_note_revisions(note_id,body,edited_at) VALUES(?, 'перезапись', '2026')").run(wish.id),/only owner notes/);
  const get=async()=>(await (await req('customer/order?id='+a,undefined,alice)).json()).order;
  assert.equal((await req('customer/add-note',{id:a,noteId:own.id,body:'Попытка сменить текст владельца.'},alice)).status,409);
  assert.equal((await req('customer/add-note',{id:sibling,noteId:wish.id,body:'Не та заявка.'},alice)).status,409);
  assert.equal((await req('customer/add-note',{id:a,noteId:wish.id,body:'Новый стих: про снег.'},alice)).status,201);
  assert.equal((await req('customer/add-note',{id:a,noteId:wish.id,body:'Вторая одновременная правка.'},alice)).status,409);
  let snapshot=await get();
  assert.equal(snapshot.notes.find(x=>x.id===wish.id).body,wish.body);
  const pending=snapshot.wish_proposals.find(x=>x.status==='pending');
  assert.equal(pending.target_note_id,wish.id);
  assert.equal((await decide(pending.id,'declined')).status,200);
  snapshot=await get();
  assert.equal(snapshot.notes.find(x=>x.id===wish.id).body,wish.body);
  assert.equal(snapshot.wish_proposals.find(x=>x.id===pending.id).status,'declined');
  const correct=(proposalId,auth=admin,id=a)=>req('admin/bookings/customer-notes',{id,action:'correct-declined-wish',proposalId},auth);
  assert.equal((await correct(pending.id,alice)).status,401);
  assert.equal((await correct(pending.id,admin,b)).status,409);
  assert.equal((await decide(pending.id,'approved')).status,409,'stale review buttons cannot correct a refusal');
  const corrected=await correct(pending.id);
  assert.equal(corrected.status,200);
  assert.equal((await corrected.json()).notes.find(x=>x.id===wish.id).body,'Новый стих: про снег.');
  assert.equal((await get()).wish_proposals.find(x=>x.id===pending.id).status,'approved');
  assert.equal((await correct(pending.id)).status,409,'repeated correction cannot create a duplicate');
  assert.ok(sql.prepare('SELECT declined_at,corrected_at FROM portal_wish_review_corrections WHERE proposal_id=?').get(pending.id).declined_at);

  assert.equal((await req('customer/add-note',{id:a,noteId:wish.id,body:'Устаревшая правка.'},alice)).status,201);
  const stale=(await get()).wish_proposals.find(x=>x.status==='pending');
  assert.equal((await decide(stale.id,'declined')).status,200);
  assert.equal((await req('customer/add-note',{id:a,noteId:wish.id,body:'Песня про зиму.'},alice)).status,201);
  assert.equal((await correct(stale.id)).status,409,'never apply a revision that the client has superseded');
  const accepted=(await get()).wish_proposals.find(x=>x.status==='pending');
  assert.equal((await decide(accepted.id,'approved')).status,200);
  snapshot=await get();
  assert.equal(snapshot.notes.find(x=>x.id===wish.id).body,'Песня про зиму.');
  assert.equal(sql.prepare('SELECT body FROM portal_order_notes WHERE id=?').get(wish.id).body,wish.body);
  assert.equal(snapshot.message,'Ребёнок, 8 лет\nПесня про ёлочку.');
  assert.equal(snapshot.start_at,'2099-12-30T18:00');
  assert.equal((await req('customer/add-note',{id:a,body:'Оригинальная новая просьба.'},alice)).status,201);
  const fresh=(await get()).wish_proposals.find(x=>x.status==='pending');
  assert.equal((await decide(fresh.id,'declined')).status,200);
  sql.prepare("UPDATE booking_details SET final_status='cancelled' WHERE booking_id=?").run(a);
  assert.equal((await correct(fresh.id)).status,409,'closed orders are unchanged');
  sql.prepare('UPDATE booking_details SET final_status=NULL WHERE booking_id=?').run(a);
  assert.equal((await correct(fresh.id)).status,200);
  assert.equal((await correct(fresh.id)).status,409);
  assert.equal((await get()).notes.filter(x=>x.id===fresh.id).length,1);
  const currentDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  sql.prepare("UPDATE slots SET start_at=?,end_at=? WHERE id=(SELECT slot_id FROM bookings WHERE id=?)").run(currentDay+'T18:00',currentDay+'T18:30',a);
  snapshot=await get();
  assert.equal(snapshot.wish_window.can_edit,false);assert.equal(snapshot.wish_window.visit_day,true);
  assert.equal((await req('customer/add-note',{id:a,noteId:wish.id,body:'Слишком поздно.'},alice)).status,409);
  assert.equal((await req('customer/add-note',{id:a,body:'Слишком поздно и для новых.'},alice)).status,409);
  assert.equal(delivered.length,4); // One link, two posted notes and one changed note.
  for(const mail of delivered.slice(1)){
   assert.deepEqual(mail.to,['alice@example.test']);
   assert.match(mail.subject,/Обновление по вашей заявке/);
   assert.doesNotMatch(mail.text,/Подарки после звонка|согласуем по телефону|Ребёнок|my-orders#/);
  }
  await req('customer/logout',{},alice);
  assert.equal((await req('customer/orders',undefined,alice)).status,401);
 }finally{globalThis.fetch=old;}
});

test('owner can invite a previously confirmed visit but identity is not verified until the invitation is redeemed',async()=>{
 const {sql,seed,req,env}=fixture();
 const id=seed({email:'jelena@example.test',minute:'00',confirmed:true});
 const sent=[];const old=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{sent.push(JSON.parse(options.body));return Response.json({id:'test'});};
 try{
  assert.equal((await req('admin/bookings/portal-invite',{id})).status,401);
  const admin=cookie(await req('admin/login',{password:env.ADMIN_PASSWORD}));
  assert.equal((await req('admin/bookings/portal-invite',{id,email:'recipient-injection@example.test'},admin)).status,200);
  assert.equal(sent.length,1);assert.deepEqual(sent[0].to,['jelena@example.test']);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM portal_verified_bookings').get().n,0);
  assert.equal((await req('admin/bookings/portal-invite',{id},admin)).status,409);
  assert.equal(sent.length,1);
  const token=takeToken(sent[0]);
  const login=await req('customer/redeem',{token});
  assert.equal(login.status,200);
  assert.equal((await req('customer/redeem',{token})).status,400);
  const order=(await (await req('customer/order?id='+id,undefined,cookie(login))).json()).order;
  assert.equal(order.id,id);assert.equal(order.status,'confirmed');assert.equal(order.start_at,'2099-12-30T18:00');
  const verified=sql.prepare('SELECT email FROM portal_verified_bookings WHERE booking_id=?').get(id);
  assert.equal(verified.email,'jelena@example.test');
 }finally{globalThis.fetch=old;}
});

test('on a phone-sized admin card, incoming wishes are shown safely and instructions are editable before sending',async()=>{
 const dom=new JSDOM('<article></article>',{url:'https://calendar.test/admin'});
 const article=dom.window.document.querySelector('article'),calls=[];
 const panel=appendCustomerNotes(article,{id:crypto.randomUUID(),customer_note_count:1},async(path,method,payload)=>{
  calls.push({path,method,payload});
  return {notes:[{author:'client',kind:'wish',body:'<script>not executable</script>',created_at:new Date().toISOString()}]};
 });
 const contents=panel.querySelector('summary').textContent;
 assert.match(contents,/пожелания: 1/);
 panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'));await Promise.resolve();
 assert.equal(panel.querySelector('script'),null);
 assert.match(panel.querySelector('.customer-note-client p').textContent,/<script>/);
 const kind=panel.querySelector('select');kind.value='meeting';kind.onchange();
 const button=[...panel.querySelectorAll('button')].find(x=>x.textContent.includes('Вставить пример'));
 button.click();assert.match(panel.querySelector('textarea').value,/подарки/i);
 assert.ok(calls.every(call=>!call.payload));
 dom.window.close();
});

test('owner can edit a saved addition inline; cancelling keeps it and customer text has no edit control',async()=>{
 const dom=new JSDOM('<article></article>',{url:'https://calendar.test/admin'});
 const article=dom.window.document.querySelector('article'),calls=[];
 const id=crypto.randomUUID(),noteId=crypto.randomUUID();
 const created=new Date().toISOString();
 const entries=[
  {id:noteId,author:'owner',kind:'update',body:'Ориентировочно 19:00',created_at:created,version:0},
  {id:crypto.randomUUID(),author:'client',kind:'wish',body:'Разучили песенку!',created_at:created,version:0}
 ];
 let reject=true;
 const panel=appendCustomerNotes(article,{id},async(path,method,payload)=>{
  calls.push({path,method,payload});
  if(method==='PATCH'){
   if(reject){reject=false;throw new Error('Временно не удалось сохранить.');}
   entries[0]={...entries[0],body:payload.body,version:1,edited_at:created};
  }
  return {notes:entries};
 });
 const click=(root,label)=>[...root.querySelectorAll('button')].find(x=>x.textContent===label).click();
 const saved=()=>panel.querySelector('.customer-note-owner');
 const editor=()=>saved().querySelector('form');
 panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'));await Promise.resolve();
 assert.equal(panel.querySelector('.customer-note-client button'),null);
 click(saved(),'Редактировать');
 assert.equal(editor().querySelector('textarea').value,'Ориентировочно 19:00');
 editor().querySelector('textarea').value='Ориентировочно 18:30';
 click(editor(),'Отмена');
 assert.match(saved().textContent,/19:00/);
 assert.equal(calls.length,1);
 click(saved(),'Редактировать');
 editor().querySelector('textarea').value='Ориентировочно 18:30';
 click(editor(),'Сохранить изменения');await Promise.resolve();
 assert.match(editor().textContent,/Временно не удалось сохранить/);
 assert.equal(editor().querySelector('textarea').value,'Ориентировочно 18:30');
 click(editor(),'Сохранить изменения');await Promise.resolve();
 assert.equal(editor(),null);assert.match(saved().textContent,/Ориентировочно 18:30/);
 assert.match(saved().textContent,/Изменено:/);
 assert.doesNotMatch(saved().textContent,/19:00/);
 assert.match(panel.textContent,/Клиент увидит новый текст/);
 assert.match(panel.querySelector('.customer-note-client').textContent,/Разучили песенку/);
 assert.deepEqual(calls.at(-1),{path:'/api/admin/bookings/customer-notes',method:'PATCH',payload:{id,noteId,version:0,body:'Ориентировочно 18:30'}});
 dom.window.close();
});

test('wishes close at midnight before the visit in Helsinki in winter and summer',()=>{
 const winter='2026-12-30T18:30';
 assert.deepEqual(wishWindow(winter,'confirmed',null,new Date('2026-12-29T21:59:59Z')).deadline,'2026-12-29');
 assert.equal(wishWindow(winter,'confirmed',null,new Date('2026-12-29T21:59:59Z')).can_edit,true);
 const next=wishWindow(winter,'confirmed',null,new Date('2026-12-29T22:00:00Z'));
 assert.equal(next.can_edit,false);assert.equal(next.visit_day,true);
 assert.equal(wishWindow('2026-07-14T18:30','confirmed',null,new Date('2026-07-13T21:00:00Z')).can_edit,false);
 assert.equal(wishWindow(winter,'confirmed','cancelled',new Date('2026-12-29T21:59:59Z')).can_edit,false);
});

test('owner sees pending wish count immediately and compares current vs proposed before approving',async()=>{
 const dom=new JSDOM('<article></article>',{url:'https://calendar.test/admin'});
 const article=dom.window.document.querySelector('article');
 const id=crypto.randomUUID(),wishId=crypto.randomUUID(),proposalId=crypto.randomUUID();
 const current={id:wishId,author:'client',kind:'wish',body:'Текущий текст',created_at:new Date().toISOString()};
 const proposal={id:proposalId,target_note_id:wishId,status:'pending',body:'Предложенный вариант',created_at:new Date().toISOString()};
 const panel=appendCustomerNotes(article,{id,customer_note_count:1,customer_pending_wish_count:1},async(path,method,payload)=>{
  if(!payload)return {notes:[current],wishProposals:[proposal]};
  assert.deepEqual(payload,{id,action:'review-wish',proposalId,decision:'approved'});
  return {notes:[{...current,body:proposal.body}],wishProposals:[{...proposal,status:'approved'}]};
 });
 assert.match(panel.querySelector('summary').textContent,/На согласовании: 1/);
 panel.open=true;panel.dispatchEvent(new dom.window.Event('toggle'));await Promise.resolve();
 assert.match(panel.querySelector('.customer-wish-list').textContent,/Текущий согласованный текстТекущий текстПредложенный текстПредложенный вариант/);
 const button=[...panel.querySelectorAll('button')].find(x=>x.textContent==='Прочитал и согласовал');
 button.click();await Promise.resolve();
 assert.doesNotMatch(panel.querySelector('summary').textContent,/На согласовании/);
 assert.match(panel.querySelector('.customer-wish-list').textContent,/Согласовано/);
 assert.match(panel.querySelector('.customer-note-feed').textContent,/Предложенный вариант/);
 dom.window.close();
});


test('declined wishes can be explicitly corrected in the admin card',async()=>{
 const dom=new JSDOM('<article></article>',{url:'https://calendar.test/admin'});
 try{
  const {document,Event}=dom.window;
  const id=crypto.randomUUID(),proposalId=crypto.randomUUID();
  const proposal={id:proposalId,status:'declined',can_correct:1,body:'Просьба клиента',created_at:new Date().toISOString()};
  const stale={...proposal,id:crypto.randomUUID(),can_correct:0,body:'Устаревший текст'};
  const calls=[];
  const panel=appendCustomerNotes(document.querySelector('article'),{id},async(path,method,payload)=>{
   if(!payload)return {notes:[],wishProposals:[proposal,stale]};
   calls.push(payload);
   return {notes:[{id:proposalId,author:'client',kind:'wish',body:proposal.body,created_at:proposal.created_at}],
    wishProposals:[{...proposal,status:'approved',can_correct:0},stale]};
  });
  const button=()=>[...panel.querySelectorAll('button')].filter(x=>x.textContent==='Исправить отказ и согласовать');
  panel.open=true;panel.dispatchEvent(new Event('toggle'));await Promise.resolve();
  assert.equal(button().length,1);
  dom.window.confirm=()=>false;
  button()[0].click();await Promise.resolve();
  assert.equal(calls.length,0);
  dom.window.confirm=()=>true;
  button()[0].click();await Promise.resolve();
  assert.deepEqual(calls,[{id,action:'correct-declined-wish',proposalId}]);
  assert.match(panel.querySelector('.customer-wish-list article').textContent,/Согласовано/);
  assert.equal(button().length,0);
 }finally{dom.window.close();}
});


test('mail failure leaves the addition available and an unverified order never receives updates',async()=>{
 const {sql,seed,req,env}=fixture();
 const a=seed({email:'verified@example.test',minute:'00',verified:true});
 const b=seed({email:'unverified@example.test',minute:'01'});
 const admin=cookie(await req('admin/login',{password:env.ADMIN_PASSWORD}));
 const original=globalThis.fetch;
 const sent=[];
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');
  sent.push(JSON.parse(options.body));
  return new Response('',{status:503});
 };
 try{
  const path='admin/bookings/customer-notes';
  const post=async id=>req(path,{id,kind:'meeting',body:'Новый текст.'},admin);
  const aResponse=await post(a);
  assert.equal(aResponse.status,201);
  const {notes}=await aResponse.json();
  assert.equal(notes[0].mail_state,'failed');assert.equal(notes[0].body,'Новый текст.');
  assert.equal((await (await post(b)).json()).notes[0].mail_state,'skipped');
  const same=await req(path,{id:a,noteId:notes[0].id,version:0,body:'Новый текст.'},admin,'192.0.2.1','PATCH');
  assert.equal(same.status,200);
  assert.equal(sent.length,1);assert.deepEqual(sent[0].to,['verified@example.test']);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM portal_note_revisions').get().n,0);
 }finally{globalThis.fetch=original;}
});

test('customer portal only confirms a specific addition when its button is pressed',async()=>{
 const html=readFileSync(new URL('../docs/my-orders.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../docs/my-orders.js',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders',runScripts:'outside-only'});
 const {window:w}=dom;
 const id=crypto.randomUUID(),noteId=crypto.randomUUID(),withoutReading=[];
 w.fetch=async (path,options)=>{
  if(path.includes('/orders?'))return Response.json({orders:[{id,service:'Праздник',status:'confirmed'}]});
  if(path.includes('/order?'))return Response.json({order:{id,service:'Праздник',status:'confirmed',notes:[
   {id:noteId,kind:'meeting',author:'owner',body:'Подготовьте ёлку.',created_at:'2026-12-13T16:00Z',version:7}
  ]}});
  if(path.endsWith('/acknowledge-note')){withoutReading.push(JSON.parse(options.body));return Response.json({ok:true});}
  throw Error('Unexpected request: '+path);
 };
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  w.eval(js);await flush();
  w.document.querySelector('.order-row').click();await flush();
  assert.equal(withoutReading.length,0);
  const control=w.document.querySelector('#meetingNotes button');
  assert.match(control.textContent,/ознакомился/);
  control.click();await flush();
  assert.deepEqual(withoutReading,[{id,noteId,version:7}]);
  assert.match(w.document.querySelector('#meetingNotes').textContent,/Ознакомление подтверждено/);
 }finally{w.close();}
});

test('confirmation fallback shows explicit login even if another account has an active browser cookie',async()=>{
 const html=readFileSync(new URL('../docs/my-orders.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../docs/my-orders.js',import.meta.url),'utf8');
 const confirm=readFileSync(new URL('../docs/confirm-request.html',import.meta.url),'utf8');
 assert.match(confirm,/id="open-my-orders" href="\.\/my-orders\?login=1"/);
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders?login=1',runScripts:'outside-only'});
 const {window:w}=dom;
 const called=[];
 w.fetch=async (path,options)=>{
  called.push([path,options.body]);
  if(path.endsWith('/request-link'))return Response.json({ok:true});
  return Response.json({orders:[{id:crypto.randomUUID(),service:'Другая сессия'}]});
 };
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  w.eval(js);await flush();
  assert.equal(w.document.getElementById('loginPanel').hidden,false);
  assert.equal(w.document.getElementById('listPanel').hidden,true);
  assert.equal(called.length,0,'must not load orders under a previously signed-in account');
  w.document.getElementById('email').value='ilya@example.test';
  const form=w.document.getElementById('loginForm');
  form.dispatchEvent(new w.SubmitEvent('submit',{submitter:form.querySelector('button'),cancelable:true}));
  await flush();
  assert.deepEqual(called,[['/api/customer/request-link','{"email":"ilya@example.test"}']]);
 }finally{w.close();}
});

test('same browser switches session only with the second mailbox link and cannot use it to inspect the first account or admin',async()=>{
 const {seed,req}=fixture();
 const a=seed({email:'jessica@example.test',minute:'00',verified:true});
 const b=seed({email:'ilya@example.test',minute:'01',verified:true});
 const original=globalThis.fetch;
 const sent=[];
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(options.body));
  return Response.json({id:'synthetic'});
 };
 try{
  await req('customer/request-link',{email:'jessica@example.test'});
  const j=cookie(await req('customer/redeem',{token:takeToken(sent[0])}));
  assert.equal((await req('customer/order?id='+b,undefined,j)).status,404);
  await req('customer/request-link',{email:'ilya@example.test'},j);
  assert.deepEqual(sent[1].to,['ilya@example.test']);
  const before=await (await req('customer/orders',undefined,j)).json();
  assert.equal(before.account_email,'jessica@example.test');
  const i=cookie(await req('customer/redeem',{token:takeToken(sent[1])},j));
  assert.ok(i);assert.notEqual(i,j);
  const after=await (await req('customer/orders',undefined,i)).json();
  assert.equal(after.account_email,'ilya@example.test');assert.deepEqual(after.orders.map(x=>x.id),[b]);
  assert.equal((await req('customer/order?id='+a,undefined,i)).status,404);
  assert.equal((await req('admin/dashboard',undefined,i)).status,401);
 }finally{globalThis.fetch=original;}
});

test('notification opens only its own order, never the active account list on unauthorized access',async()=>{
 const id=crypto.randomUUID();
 const html=readFileSync(new URL('../docs/my-orders.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../docs/my-orders.js',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://calendar.test/my-orders?order='+id,runScripts:'outside-only'});
 const {window:w}=dom;
 const called=[];
 w.fetch=async path=>{called.push(path);return Response.json({error:'Заявка не найдена.'},{status:404});};
 try{
  w.eval(js);await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(called,['/api/customer/order?id='+id]);
  assert.equal(w.document.getElementById('listPanel').hidden,true);
  assert.equal(w.document.getElementById('loginPanel').hidden,false);
  assert.match(w.document.getElementById('status').textContent,/email из этой заявки/);
 }finally{w.close();}
});

test('owner sees Helsinki activity directly below the client section heading',async()=>{
 const dom=new JSDOM('<article></article>',{url:'https://calendar.test/admin'});
 const card=dom.window.document.querySelector('article');
 try{
  const request=async()=>({notes:[],wishProposals:[],activity:{signed_in_at:'2026-12-13T17:17:00Z',opened_at:'2026-12-13T17:18:00Z'}});
  const panel=appendCustomerNotes(card,{id:crypto.randomUUID()},request);
  panel.open=true;
  const refresh=[...panel.querySelectorAll('button')].find(x=>x.textContent==='Обновить переписку');
  await refresh.onclick();
  const badge=panel.querySelector('summary').nextElementSibling;
  assert.ok(badge.classList.contains('customer-activity-banner'));
  assert.equal(badge.hidden,false);assert.equal(badge.getAttribute('role'),'status');
  assert.match(badge.textContent,/Последний вход: 13\.12\.2026, 19:17/);
  assert.match(badge.textContent,/Открытие этой заявки: 13\.12\.2026, 19:18/);
  assert.match(badge.textContent,/Время Финляндии/);
 }finally{dom.window.close();}
});

test('test email design remains available to the owner as a collapsed settings panel only',()=>{
 const html=readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8');
 const dom=new JSDOM(html);
 const {document}=dom.window;
 const panel=document.querySelector('[data-admin-page="settings"] #mailTestPanel');
 assert.equal(panel.tagName,'DETAILS');
 assert.equal(panel.open,false);
 assert.equal(panel.querySelector('summary').textContent,'Проверка писем');
 assert.deepEqual([...panel.querySelector('#sampleTheme').options].map(option=>option.value),['light','dark']);
 assert.equal(panel.querySelector('#sampleSend').type,'button');
 assert.equal(document.querySelector('[data-admin-page="orders"] #mailTestPanel'),null);
 assert.equal(document.querySelectorAll('#mailTestPanel').length,1);
 dom.window.close();
});

test('owner open communication refreshes on visibility without disturbing either composer',async()=>{
 const dom=new JSDOM('<details open class="booking-disclosure"><summary>Заявка</summary><article></article></details>',{url:'https://calendar.test/admin',pretendToBeVisual:true});
 try{
  const {document,Event}=dom.window;
  const ticks=[];dom.window.setInterval=(callback,delay)=>{ticks.push({callback,delay});return ticks.length;};
  dom.window.clearInterval=()=>{};
  let reads=0,proposals=[],opened=null,notes=[{id:'owner1',author:'owner',kind:'update',body:'Первый текст',created_at:'2026-12-13T16:00:00Z'}];
  const panel=appendCustomerNotes(document.querySelector('article'),{id:crypto.randomUUID()},async(path,method,payload)=>{
   assert.equal(payload,undefined);reads++;
   return {notes,wishProposals:proposals,activity:{opened_at:opened}};
  });
  const docEvent=()=>document.dispatchEvent(new Event('visibilitychange'));
  panel.open=true;panel.dispatchEvent(new Event('toggle'));await Promise.resolve();
  const compose=panel.querySelector('textarea');compose.value='Несохранённое дополнение';compose.focus();
  assert.equal(ticks.length,1);assert.equal(ticks[0].delay,4000);
  proposals=[{id:'wish1',status:'pending',body:'Пожелание клиента',created_at:'2026-12-13T16:00:00Z'}];
  opened='2026-12-13T19:00:00Z';docEvent();await Promise.resolve();
  assert.match(panel.querySelector('summary').textContent,/На согласовании: 1/);
  assert.match(panel.querySelector('.customer-activity-banner').textContent,/21:00/);
  assert.equal(document.activeElement,compose);assert.equal(compose.value,'Несохранённое дополнение');
  panel.querySelector('.customer-note-feed button').click();
  const edit=panel.querySelector('.customer-note-edit textarea');edit.value='Несохранённая правка';
  notes=[{...notes[0],body:'Изменено в другом окне'}];
  proposals=[...proposals,{id:'wish2',status:'pending',body:'Второе пожелание',created_at:'2026-12-13T16:00:01Z'}];
  ticks[0].callback();await Promise.resolve();
  assert.match(panel.querySelector('summary').textContent,/На согласовании: 2/);
  assert.equal(document.activeElement,edit);assert.equal(edit.value,'Несохранённая правка');
  assert.match(panel.querySelector('.customer-note-feed').textContent,/Первый текст/);
  const before=reads;
  panel.closest('.booking-disclosure').open=false;
  ticks[0].callback();await Promise.resolve();
  assert.equal(reads,before);
 }finally{dom.window.close();}
});
