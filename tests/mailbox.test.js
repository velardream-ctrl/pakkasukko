import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHmac,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {listMailbox,mailDetail,mailAction,markAllRead,unreadCount,saveSent,mailFiles} from '../src/mailbox.js';
import {mountMailbox} from '../docs/mailbox-admin.js';
import worker from '../src/worker.js';

const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8');
const adminHTML=readFileSync(new URL('../docs/admin.html',import.meta.url),'utf8');
const sample='resend:fedcba98-7654-4321-aaaa-111122223333'; // test fixture identity
const pdfId='2a0c9ce0-3112-4728-976e-47ddcd16a318';
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(schema);
 const prepare=(stmt,params=[])=>({bind:(...args)=>prepare(stmt,args),
  first:()=>sql.prepare(stmt).get(...params),all:()=>({results:sql.prepare(stmt).all(...params)}),
  run:()=>({meta:sql.prepare(stmt).run(...params)})});
 const db={prepare,batch(batch){sql.exec('BEGIN');try{for(const stmt of batch)stmt.run();sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const add=(id=randomUUID(),body='Строка 1\nСтрока 2',status='unread')=>{sql.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?)').run(id,'Имя','sender@example.test',body,status,'2026-12-13T13:28:47.295Z');return id;};
 return {db,sql,add};
}
test('legacy screenshot example retains paragraphs; 101 letters go in pages without returning any bodies',async()=>{
 const {db,add}=fixture();
 add(sample,'Тема: Проверка почты Pakkasukko\n\nТестовое письмо. Отвечать не нужно.\n\nВложения: 1 (доступны в Resend).');
 for(let i=0;i<100;i++)add();
 const first=await listMailbox(db,'inbox',1);
 const last=await listMailbox(db,'inbox',99);
 assert.equal(first.total,101);assert.equal(first.pages,5);assert.equal(first.messages.length,25);
 assert.equal(last.page,5);assert.equal(last.messages.length,1);assert.equal(first.unread,101);
 assert.ok(first.messages.every(m=>!('message' in m)));
 const row=first.messages.find(m=>m.id===sample);
 assert.equal(row.subject,'Проверка почты Pakkasukko');assert.equal(row.attachment_count,1);
 const opened=await mailDetail(db,sample,{markRead:true});
 assert.equal(opened.message,'Тестовое письмо. Отвечать не нужно.');assert.equal(opened.status,'read');
 assert.equal(await unreadCount(db),100);
});
test('move and restore spam or trash; read-all only changes inbox; new outgoing copy is separate',async()=>{
 const {db,add}=fixture();
 const a=add(), b=add(), c=add();
 assert.ok(await mailAction(db,a,'spam'));
 assert.ok(await mailAction(db,a,'trash'));
 assert.ok(await mailAction(db,b,'trash'));
 await markAllRead(db);
 assert.equal((await mailDetail(db,a)).status,'unread');
 assert.equal((await mailDetail(db,b)).status,'unread');
 assert.equal((await mailDetail(db,c)).status,'read');
 await mailAction(db,a,'restore');
 assert.equal((await mailDetail(db,a)).folder,'spam');
 await mailAction(db,a,'restore');
 assert.equal((await mailDetail(db,a)).folder,'inbox');
 assert.equal((await mailDetail(db,b)).folder,'trash');
 assert.ok(await mailAction(db,c,'unread'));assert.equal(await unreadCount(db),2);
 await saveSent(db,{to:'client@example.test',subject:'Ваше письмо',message:'Текст',from:'Pakkasukko'});
 const sent=(await listMailbox(db,'sent',1)).messages[0];
 assert.equal(sent.subject,'Ваше письмо');assert.equal((await mailDetail(db,sent.id)).message,'Текст');
 assert.equal(await mailAction(db,sent.id,'spam'),false);
 await mailAction(db,sent.id,'trash');await mailAction(db,sent.id,'restore');
 assert.equal((await mailDetail(db,sent.id)).folder,'sent');
});
test('download uses a fresh dedicated attachment URL, never sends key to CDN, forces safe download',async()=>{
 const {db,add}=fixture();add(sample);
 const env={DB:db,RESEND_INBOUND_API_KEY:'synthetic'};
 const respond=value=>Response.json(value),fail=(error,status)=>Response.json({error},{status});
 const source=sample.slice(7),list='https://api.resend.com/emails/receiving/'+source+'/attachments';
 const url='https://cdn.resend.app/'+source+'/attachments/'+pdfId+'?signature=temporary';
 let calls=[];
 const provider=async(path,opts)=>{
  calls.push(path);
  if(path===url){assert.equal(opts.headers,undefined);return new Response('PDF example');}
  assert.equal(opts.headers.Authorization,'Bearer synthetic');
  const data={id:pdfId,filename:'Список.pdf',size:11,download_url:url};
  return Response.json(path===list+'?limit=100'?{data:[data]}:data);
 };
 const fields=await (await mailFiles(env,sample,null,respond,fail,provider)).json();
 assert.deepEqual(fields.files,[{id:pdfId,name:'Список.pdf',size:11}]);
 const file=await mailFiles(env,sample,pdfId,respond,fail,provider);
 assert.equal(await file.text(),'PDF example');assert.match(file.headers.get('Content-Disposition'),/^attachment;/);
 assert.equal(file.headers.get('Content-Type'),'application/octet-stream');
 assert.deepEqual(calls,[list+'?limit=100',list+'/'+pdfId,url]);
 calls=[];
 const denied=await mailFiles(env,sample,pdfId,respond,fail,path=>{calls.push(path);return Response.json({id:pdfId,download_url:'https://example.test/other'});});
 assert.equal(denied.status,502);assert.deepEqual(calls,[list+'/'+pdfId]);
 assert.equal((await mailFiles(env,'resend:'+randomUUID(),pdfId,respond,fail,()=>assert.fail())).status,404);
});
test('worker checks owner session on every mailbox endpoint before exposing letters or files',async()=>{
 const {db,sql,add}=fixture();add(sample,'Тема: Привет\n\nПроверка');
 const token=randomUUID()+randomUUID(),PASS='test-password';
 sql.prepare('INSERT INTO sessions VALUES(?,?)').run(createHmac('sha256',PASS).update('pakkasukko-owner-session:v2:'+token).digest('hex'),Date.now()+10000);
 const env={DB:db,ADMIN_PASSWORD:PASS,SESSION_SECRET:'test-session'};
 const headers={Cookie:'pakkasukko_session='+token,Origin:'https://mailbox.test'};
 const request=(path,extra)=>new Request('https://mailbox.test/api/admin/messages/'+path,extra);
 assert.equal((await worker.fetch(request('list'),env,{})).status,401);
 assert.equal((await worker.fetch(request('files?id='+sample+'&attachment='+pdfId),env,{})).status,401);
 const list=await (await worker.fetch(request('list',{headers}),env,{})).json();
 assert.equal(list.messages[0].subject,'Привет');
 const opened=await (await worker.fetch(request('open',{headers,method:'POST',body:JSON.stringify({id:sample})}),env,{})).json();
 assert.equal(opened.message.message,'Проверка');
});
test('admin shows closed subjects only, opens one body and restores inbox navigation',async()=>{
 const dom=new JSDOM(adminHTML,{url:'https://mailbox.test/admin#messages'});
 const doc=dom.window.document;
 doc.getElementById('dashboard').classList.remove('hidden');
 const overview={id:sample,contact:'sender@example.test',subject:'Проверка почты Pakkasukko',status:'unread',folder:'inbox',attachment_count:1,created_at:'2026-12-13T13:28:47.295Z'};
 const request=async(path,method,payload)=>{
  if(path.includes('/list?'))return {messages:[overview],page:1,pages:5,unread:1};
  if(path.endsWith('/open')){
   assert.equal(method,'POST');assert.equal(payload.id,sample);
   return {message:{...overview,status:'read',message:'Тестовое письмо.\nОтвечать не нужно.'},unread:0};
  }
  if(path.includes('/files?id='))return {files:[{id:pdfId,name:'Пример.pdf',size:75}]};
  assert.fail('Unexpected path '+path);
 };
 const panel=mountMailbox(doc,dom.window,request,()=>{});
 await panel.refresh();
 assert.equal(doc.getElementById('mailReader').hidden,true);
 assert.match(doc.querySelector('.mail-row').textContent,/Проверка почты Pakkasukko/);
 assert.doesNotMatch(doc.getElementById('messageList').textContent,/Отвечать не нужно/);
 assert.equal(doc.getElementById('mailPagination').hidden,false);
 doc.querySelector('.mail-row').click();await Promise.resolve();
 assert.equal(doc.getElementById('mailListView').hidden,true);
 assert.equal(doc.querySelector('#mailReader h3').textContent,'Проверка почты Pakkasukko');
 assert.equal(doc.querySelector('.mail-body').textContent,'Тестовое письмо.\nОтвечать не нужно.');
 assert.equal(doc.querySelector('.mail-reader .mail-unread'),null);
 [...doc.querySelectorAll('#mailReader button')].find(b=>b.textContent==='Показать вложения').click();await Promise.resolve();
 assert.match(doc.querySelector('.mail-files a').textContent,/Пример.pdf/);
 doc.querySelector('#mailReader button').click();await Promise.resolve();
 assert.equal(doc.getElementById('mailReader').hidden,true);
 dom.window.close();
});
