import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../src/worker.js';
import {initial,deviceFor} from '../docs/site.js';
import {currentCopy} from '../src/privacy-copy.js';
const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
function fixture(){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(schema);
  function prepare(sql,args=[]){
    const stmt=sqlite.prepare(sql);
    return {bind:(...values)=>prepare(sql,values),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>{const v=stmt.run(...args);return {meta:{changes:v.changes,last_row_id:v.lastInsertRowid}};}};
  }
  const env={DB:{prepare,batch(entries){sqlite.exec('BEGIN');try{const results=entries.map(e=>e.run());sqlite.exec('COMMIT');return results;}catch(error){sqlite.exec('ROLLBACK');throw error;}}},SESSION_SECRET:crypto.randomUUID(),ADMIN_PASSWORD:crypto.randomUUID()};
  let cookie='';
  async function request(path,body,origin='https://preview.test'){
    const r=await worker.fetch(new Request('https://preview.test/api/'+path,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),env,{});
    if(path==='admin/login'&&r.ok)cookie=r.headers.get('Set-Cookie').split(';')[0];return r;
  }
  return {request,sqlite,login:()=>request('admin/login',{password:env.ADMIN_PASSWORD})};
}
test('draft publication, revision conflict, restoration, session revocation and public isolation',async()=>{
  const {request,login}=fixture(),model=initial();model.texts['top-1']='Зима';model.texts['booking:fare-explanation']='Уточнённые условия расчёта стоимости';model.snow={enabled:false,intensity:0,area:'hero'};
  assert.equal((await request('admin/editor')).status,401);
  assert.equal((await login()).status,200);
  assert.equal((await request('admin/editor',{id:0,model},'https://other.test')).status,403);
  assert.equal((await request('admin/editor',{id:0,model})).status,200);
  assert.deepEqual((await (await request('public-config')).json()).site,{});
  assert.equal((await request('admin/editor',{id:0,model,publish:true})).status,409);
  assert.equal((await request('admin/editor',{id:1,model,publish:true})).status,200);
  assert.deepEqual((await (await request('public-config')).json()).site,model);
  assert.equal((await request('admin/editor',{id:2,restore:1})).status,200);
  assert.equal((await request('bookings',{name:'test'})).status,503);
  assert.equal((await request('admin/logout',{})).status,200);
  assert.equal((await request('admin/export')).status,401);
});
test('calendar conflict, confirmation, cancellation, second booking and completion',async()=>{
  const {request,sqlite,login}=fixture();await login();
  const slot={startAt:'2099-12-22T15:30',minutes:30};
  const id=(await (await request('admin/slots',slot)).json()).id;
  assert.equal((await request('admin/slots',{...slot,status:'blocked'})).status,409);
  for(const key of ['one','two'])sqlite.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at) VALUES(?,?,'gift','test','test','test','test','pending','test')").run(key,id);
  const status=(id,status)=>request('admin/bookings/status',{id,status});
  assert.equal((await status('one','confirmed')).status,200);
  assert.equal((await status('two','confirmed')).status,409);
  assert.equal((await status('one','cancelled')).status,200);
  assert.equal((await status('two','confirmed')).status,200);
  assert.equal((await status('two','completed')).status,200);
  assert.match(await (await request('admin/export')).text(),/completed/);
});
test('login throttling and responsive profiles',async()=>{
  const {request}=fixture();
  for(let i=0;i<8;i++)assert.equal((await request('admin/login',{password:'wrong'})).status,401);
  assert.equal((await request('admin/login',{password:'wrong'})).status,429);
  for(const [w,h,d] of [[320,640,'phone'],[844,390,'phone'],[820,1180,'tablet'],[1180,820,'tablet'],[1440,900,'desktop']])assert.equal(deviceFor(w,h),d);
});

test('obsolete privacy defaults are replaced without rewriting custom content',()=>{
 const model=initial();model.texts={'privacy-0':'ВАШИ ДАННЫЕ — ПОД ЗАЩИТОЙ','privacy-2':"До публикации политики конфиденциальности и реквизитов организатора приём заявок отключён. После запуска данные о бронировании будут использоваться только для согласования мероприятия, храниться в отдельной базе Pakkasukko и не публиковаться в календаре.",'footer-9':' Pakkasukko · Тестовый макет','privacy-3':'Собственный текст владельца'};
 const next=currentCopy(model);assert.match(next.texts['privacy-2'],/соблюдает конфиденциальность/);assert.equal(next.texts['footer-9'],' Pakkasukko');assert.equal(next.texts['privacy-3'],model.texts['privacy-3']);assert.equal(model.texts['privacy-0'],'ВАШИ ДАННЫЕ — ПОД ЗАЩИТОЙ');
 const html=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');assert.match(html,/href="\.\/privacy\.html"/);assert.doesNotMatch(html,/Pakkasukko · Тестовый макет/);
});

test('RUN-031: long stock privacy text migrates to short homepage copy',()=>{
 const model=initial();model.texts={'privacy-2':"Каждый праздник — это часть вашей личной истории, и мы относимся к ней с уважением.\n\nДед Мороз Pakkasukko обязуется соблюдать конфиденциальность при посещении частных домов, семейных праздников, детских учреждений и корпоративных мероприятий. Личная информация, семейные обстоятельства, содержание частных разговоров и другие сведения, ставшие известными артисту во время выступления, не разглашаются без соответствующего разрешения, за исключением случаев, предусмотренных законом.\n\nФото- и видеосъёмка со стороны артиста, а также публикация материалов с участием гостей и детей осуществляются только с необходимого предварительного разрешения.\n\nПерсональные данные, предоставленные при бронировании, используются для организации праздника, связи с заказчиком, оказания услуг и выполнения обязательств по законодательству Финляндии.\n\nПусть воспоминания о празднике остаются вашими, а доверие — нашим общим правилом.",'privacy-3':"Подробнее об обработке персональных данных (GDPR) ↗"};
 const next=currentCopy(model);assert.equal(next.texts['privacy-2'],"Дед Мороз Pakkasukko соблюдает конфиденциальность во время семейных и корпоративных праздников, уважает частную жизнь гостей и не разглашает личные сведения без соответствующего разрешения, кроме случаев, предусмотренных законом.");assert.equal(next.texts['privacy-3'],"Подробнее о конфиденциальности и защите данных ↗");
 const html=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');assert.ok(html.includes(next.texts['privacy-2']));assert.ok(!html.includes(model.texts['privacy-2']));
 const policy=readFileSync(new URL('../docs/privacy.html',import.meta.url),'utf8');assert.match(policy,/Конфиденциальность во время праздника/);
});

test('music config is public only when enabled and admin is protected',async()=>{const {request,login}=fixture();assert.equal((await request('admin/music/config')).status,401);const config=await (await request('music/config')).json();assert.equal(config.volume,15);assert.equal(config.autoplay,true);assert.deepEqual(config.tracks,[]);await login();assert.equal((await request('admin/music/config')).status,200);assert.equal((await request('admin/music/config',{enabled:true,autoplay:true,volume:15,tracks:[]})).status,503);});

test('RUN-034: reschedule is atomic, preserves identity and prevents overlap',async()=>{
 const {request,sqlite,login}=fixture();await login();
 const create=async(startAt,status='open')=>(await (await request('admin/slots',{startAt,minutes:30,status})).json()).id;
 const a=await create('2099-12-20T10:00'),b=await create('2099-12-20T11:00'),c=await create('2099-12-20T12:00','blocked');
 for(const [id,slot] of [['move-one',a],['move-two',b]]){sqlite.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at) VALUES(?,?,'gift','test','test','test','test','pending','test')").run(id,slot);assert.equal((await request('admin/bookings/status',{id,status:'confirmed'})).status,200);}
 const move=(startAt,extra={})=>request('admin/bookings/move',{id:'move-one',oldStart:'2099-12-20T10:00',oldEnd:'2099-12-20T10:30',startAt,minutes:30,releaseOld:true,...extra});
 assert.equal((await move('2099-12-20T11:00')).status,409);
 assert.equal((await move('2099-12-20T12:00')).status,409);
 assert.equal(sqlite.prepare("SELECT slot_id FROM bookings WHERE id='move-one'").get().slot_id,a);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM booking_moves').get().n,0);
 assert.equal((await move('2099-12-21T13:00')).status,200);
 const moved=sqlite.prepare("SELECT b.id,b.status,s.start_at,s.status AS slot_status FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.id='move-one'").get();
 assert.equal(moved.id,'move-one');assert.equal(moved.status,'confirmed');assert.equal(moved.slot_status,'reserved');assert.equal(moved.start_at,'2099-12-21T13:00');
 assert.equal(sqlite.prepare('SELECT status FROM slots WHERE id=?').get(a).status,'open');
 assert.equal((await (await request('admin/bookings/move-history?id=move-one')).json()).moves.length,1);
 assert.equal((await move('2099-12-22T10:00')).status,409);
 assert.equal((await request('admin/slots/edit',{id:a,startAt:'2099-12-20T11:00',minutes:30,status:'open'})).status,409);
 assert.equal((await request('admin/slots/edit',{id:a,startAt:'2099-12-20T09:00',minutes:30,status:'open'})).status,200);
});

test('RUN-035: only the authenticated owner can move an individual letter to trash',async()=>{
 const {request,sqlite,login}=fixture();
 const one=crypto.randomUUID(),two=crypto.randomUUID();
 const insert=sqlite.prepare("INSERT INTO messages(id,name,contact,message,status,created_at) VALUES(?,?,?,?,?,?)");
 insert.run(one,'One','one@example.test','Test message','unread','2026-11-25');
 insert.run(two,'Two','two@example.test','Another message','read','2026-11-25');
 assert.equal((await request('admin/messages/delete',{id:one})).status,401);
 await login();
 assert.equal((await request('admin/messages/delete',{id:one},'https://other.test')).status,403);
 assert.equal((await request('admin/messages/delete',{id:one})).status,200);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,2);
 assert.equal((await request('admin/messages/delete',{id:one})).status,409);
 assert.deepEqual((await (await request('admin/messages/list')).json()).messages.map(r=>r.id),[two]);
 assert.deepEqual((await (await request('admin/messages/list?folder=trash')).json()).messages.map(r=>r.id),[one]);
});

test('RUN-036: cancelled orders can be removed without affecting a new reservation or financial records',async()=>{
 const {request,sqlite,login}=fixture();
 assert.equal((await request('admin/bookings/delete',{id:'one'})).status,401);
 await login();
 const create=async(startAt)=>(await (await request('admin/slots',{startAt,minutes:30,status:'open'})).json()).id;
 const a=await create('2099-12-26T10:00'), b=await create('2099-12-26T11:00');
 const insert=sqlite.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at) VALUES(?,?,'gift','test','test','test','test','pending','test')");
 for(const [id,slot] of [['one',a],['two',a],['financial',b]])insert.run(id,slot);
 const set=(id,status)=>request('admin/bookings/status',{id,status});
 const del=id=>request('admin/bookings/delete',{id});
 assert.equal((await del('one')).status,409);
 assert.equal((await set('one','confirmed')).status,200);
 assert.equal((await del('one')).status,409);
 assert.equal((await set('one','cancelled')).status,200);
 assert.equal((await set('two','confirmed')).status,200);
 sqlite.prepare("INSERT INTO booking_quotes VALUES(?,?,?)").run('one','{}','test');
 assert.equal((await del('one')).status,200);
 assert.equal((await request('admin/bookings/restore',{id:'one'})).status,409);
 assert.equal((await request('admin/bookings/untrash',{id:'one'})).status,200);
 assert.equal((await request('admin/bookings/purge',{id:'one'})).status,404);
 assert.equal((await request('admin/bookings/restore',{id:'one'})).status,409,'time belongs to another order');
 assert.equal((await del('one')).status,200);
 assert.equal((await request('admin/bookings/purge',{id:'one'})).status,200);
 assert.equal(sqlite.prepare('SELECT booking_id FROM slots WHERE id=?').get(a).booking_id,'two');
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM booking_quotes WHERE booking_id='one'").get().n,0);
 assert.equal((await del('one')).status,409);
 assert.equal((await set('financial','confirmed')).status,200);
 sqlite.prepare('INSERT INTO invoices(booking_id,document) VALUES(?,?)').run('financial','{}');
 assert.equal((await set('financial','cancelled')).status,200);
 assert.equal((await del('financial')).status,409);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM invoices').get().n,1);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM bookings').get().n,2);
});

test('admin live revisions are private and record a quoted, email-confirmed order and its deletion',async()=>{
 const {request,sqlite,login}=fixture();
 assert.equal((await request('admin/live-stamp')).status,401);
 await login();
 const read=async()=> (await (await request('admin/live-stamp')).json()).versions;
 const previous=await read();
 const slot=(await (await request('admin/slots',{startAt:'2099-12-27T11:00',minutes:30,status:'open'})).json()).id;
 sqlite.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at,email) VALUES('archive-test',?,'gift','test','test','test','test','pending','test','owner@example.test')").run(slot);
 sqlite.prepare("INSERT INTO booking_quotes VALUES('archive-test','{}','test')").run();
 sqlite.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES('archive-test','verify','gift',0),('archive-test','confirmed','gift',0)").run();
 const created=await read();assert.ok(created.orders>(previous.orders||0));assert.ok(!('email' in created));
 assert.equal((await request('admin/bookings/status',{id:'archive-test',status:'cancelled'})).status,200);
 const removed=await request('admin/bookings/delete',{id:'archive-test'});
 assert.equal(removed.status,200,await removed.text());
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM booking_receipt_mail WHERE booking_id='archive-test'").get().n,2);
 assert.equal((await request('admin/bookings/purge',{id:'archive-test'})).status,200);
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM booking_receipt_mail WHERE booking_id='archive-test'").get().n,0);
 assert.equal(sqlite.prepare("SELECT status FROM slots WHERE id=?").get(slot).status,'open');
 assert.ok((await read()).orders>created.orders);
});

test('undo accidental completion or cancellation without issuing receipts, and hold the original slot',async()=>{
 const {request,sqlite,login}=fixture();
 await login();
 const slot=(await (await request('admin/slots',{startAt:'2099-12-28T15:00',minutes:30,status:'open'})).json()).id;
 sqlite.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,city,address,status,created_at) VALUES('undo',?,'gift','test','test','test','test','pending','test')").run(slot);
 const set=status=>request('admin/bookings/status',{id:'undo',status});
 const restore=()=>request('admin/bookings/restore',{id:'undo'});
 assert.equal((await set('confirmed')).status,200);
 assert.equal((await set('completed')).status,200);
 assert.equal((await request('admin/bookings/delete',{id:'undo'})).status,409);
 const completed=await restore();assert.equal(completed.status,200,await completed.text());
 assert.equal(sqlite.prepare("SELECT final_status FROM booking_details WHERE booking_id='undo'").get().final_status,null);
 assert.equal(sqlite.prepare("SELECT booking_id FROM slots WHERE id=?").get(slot).booking_id,'undo');
 assert.equal((await restore()).status,409);
 assert.equal((await set('cancelled')).status,200);
 assert.equal(sqlite.prepare("SELECT status FROM slots WHERE id=?").get(slot).status,'open');
 assert.equal((await restore()).status,200);
 assert.equal(sqlite.prepare("SELECT status FROM slots WHERE id=?").get(slot).status,'reserved');
 assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM cash_receipts").get().n,0);
});
