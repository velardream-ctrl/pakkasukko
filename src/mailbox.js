const folderSQL="COALESCE(x.folder,'inbox')";
const tables=' FROM messages m LEFT JOIN mailbox_meta x ON x.message_id=m.id';
const headersSQL=`m.id,m.name,m.contact,m.status,m.created_at,${folderSQL} AS folder,
 COALESCE(x.subject,CASE WHEN substr(m.message,1,6)='Тема: ' AND instr(m.message,char(10)||char(10))>6
 THEN substr(m.message,7,instr(m.message,char(10)||char(10))-7) ELSE m.name END) AS subject,
 COALESCE(x.attachment_count,0) + CASE WHEN m.id LIKE 'resend:%' AND x.subject IS NULL AND substr(m.message,-20)='(доступны в Resend).' THEN 1 ELSE 0 END AS attachment_count`;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validId=id=>typeof id==='string'&&((!id.includes(':')&&uuid.test(id))||(/^(resend|sent):/.test(id)&&uuid.test(id.split(':')[1])&&id.split(':').length===2));
const inboundId=id=>id.startsWith('resend:')&&uuid.test(id.slice(7))?id.slice(7):null;

export async function unreadCount(db){
 const row=await db.prepare(`SELECT COUNT(*) AS n${tables} WHERE ${folderSQL}='inbox' AND m.status='unread'`).first();
 return row?.n||0;
}
export async function listMailbox(db,folder,page){
 const filter=['inbox','unread','read','sent','spam','trash'].includes(folder)?folder:'inbox';
 const known=['unread','read'].includes(filter);
 const actual=known?'inbox':filter;
 const criteria=` WHERE ${folderSQL}=?`+(known?' AND m.status=?':'');
 const args=known?[actual,filter]:[actual];
 const pageSize=25;
 const count=await db.prepare('SELECT COUNT(*) AS n'+tables+criteria).bind(...args).first();
 const total=count?.n||0;
 const pages=Math.max(1,Math.ceil(total/pageSize));
 const current=Math.min(pages,Math.max(1,Math.floor(Number(page)||1)));
 const result=await db.prepare('SELECT '+headersSQL+tables+criteria+' ORDER BY m.created_at DESC,m.id DESC LIMIT ? OFFSET ?')
  .bind(...args,pageSize,(current-1)*pageSize).all();
 return {messages:result.results||[],page:current,pages,total,unread:await unreadCount(db)};
}
function unpack(row){
 if(row.legacy&&row.message.startsWith('Тема: ')){
  const end=row.message.indexOf('\n\n');
  if(end>6){
   const body=row.message.slice(end+2);
   return row.id.startsWith('resend:')?body.replace(/\n\nВложения: \d+ \(доступны в Resend\)\.$/,''):body;
  }
 }
 return row.message;
}
async function find(db,id){
 if(!validId(id))return null;
 return db.prepare('SELECT '+headersSQL+',m.message,x.subject IS NULL AS legacy'+tables+' WHERE m.id=?').bind(id).first();
}
export async function mailDetail(db,id,{markRead=false}={}){
 const row=await find(db,id);
 if(!row)return null;
 if(markRead&&row.status==='unread'&&row.folder==='inbox'){
  await db.prepare("UPDATE messages SET status='read' WHERE id=? AND status='unread'").bind(id).run();
  row.status='read';
 }
 return {...row,message:unpack(row)};
}
export async function mailAction(db,id,action){
 if(!validId(id))return false;
 if(['read','unread'].includes(action)){
  const r=await db.prepare('UPDATE messages SET status=? WHERE id=? AND NOT EXISTS (SELECT 1 FROM mailbox_meta WHERE message_id=messages.id AND folder!=?)').bind(action,id,'inbox').run();
  return Boolean(r.meta.changes);
 }
 if(action==='spam'){
  const r=await db.prepare(`INSERT INTO mailbox_meta(message_id,folder,restore_folder) SELECT m.id,'spam','inbox'${tables}
   WHERE m.id=? AND ${folderSQL}='inbox' ON CONFLICT(message_id) DO UPDATE SET folder='spam',restore_folder='inbox'`).bind(id).run();
  return Boolean(r.meta.changes);
 }
 if(action==='trash'){
  const r=await db.prepare(`INSERT INTO mailbox_meta(message_id,folder,restore_folder) SELECT m.id,'trash',${folderSQL}${tables}
   WHERE m.id=? AND ${folderSQL}!='trash' ON CONFLICT(message_id) DO UPDATE SET folder='trash',restore_folder=excluded.restore_folder`).bind(id).run();
  return Boolean(r.meta.changes);
 }
 if(action==='restore'){
  const r=await db.prepare("UPDATE mailbox_meta SET folder=CASE WHEN folder='spam' THEN 'inbox' ELSE restore_folder END WHERE message_id=? AND folder IN ('trash','spam')").bind(id).run();
  return Boolean(r.meta.changes);
 }
 return false;
}
export async function markAllRead(db){
 await db.prepare("UPDATE messages SET status='read' WHERE status='unread' AND NOT EXISTS (SELECT 1 FROM mailbox_meta WHERE message_id=messages.id AND folder!='inbox')").run();
}
export async function saveSent(db,{to,subject,message,from}){
 const id='sent:'+crypto.randomUUID();
 await db.batch([
  db.prepare("INSERT INTO messages(id,name,contact,message,status,created_at) VALUES(?,?,?,?,'read',?)").bind(id,from,to,message,new Date().toISOString()),
  db.prepare("INSERT INTO mailbox_meta(message_id,subject,folder,restore_folder) VALUES(?,?,'sent','sent')").bind(id,subject)
 ]);
}
const providerOptions=key=>({headers:{Authorization:'Bearer '+key,'User-Agent':'Pakkasukko/1.0',Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000)});
export async function mailFiles(env,id,attachment,reply,fail,fetcher=(...args)=>fetch(...args)){
 const ownId=typeof id==='string'?inboundId(id):null;
 if(!ownId||!await find(env.DB,id))return fail('Письмо не найдено.',404);
 if(attachment!==null&&!uuid.test(attachment))return fail('Вложение не найдено.',404);
 if(!env.RESEND_INBOUND_API_KEY)return fail('Приём почты не настроен.',503);
 const root='https://api.resend.com/emails/receiving/'+ownId+'/attachments';
 try{
  const path=attachment===null?root+'?limit=100':root+'/'+attachment;
  const response=await fetcher(path,providerOptions(env.RESEND_INBOUND_API_KEY));
  if(!response.ok)return fail(response.status===404?'Файл больше не доступен у почтового сервиса.':'Не удалось получить вложения. Попробуйте ещё раз.',response.status===404?404:502);
  const data=await response.json();
  if(attachment===null)return reply({files:(Array.isArray(data.data)?data.data:[]).filter(file=>uuid.test(file?.id||'')).slice(0,100).map(file=>({
   id:file.id,name:String(file.filename||'Вложение').slice(0,255),size:Number.isFinite(file.size)?file.size:null
  }))});
  const link=new URL(data.download_url);
  if(data.id!==attachment||link.origin!=='https://cdn.resend.app'||link.username||link.password||link.pathname!=='/'+ownId+'/attachments/'+attachment)return fail('Почтовый сервис вернул неизвестную ссылку на файл.',502);
  const file=await fetcher(link.href,{redirect:'manual',signal:AbortSignal.timeout(15000)});
  if(!file.ok||file.status!==200||!file.body)return fail('Не удалось скачать вложение.',502);
  const name=String(data.filename||'attachment').slice(0,180).replace(/[\x00-\x1f\x7f/\\]/g,'_').toWellFormed();
  const encoded=encodeURIComponent(name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
  return new Response(file.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=attachment; filename*=UTF-8''"+encoded,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Cache-Control':'private, no-store'}});
 }catch{return fail('Не удалось получить вложения. Попробуйте ещё раз.',502);}
}
