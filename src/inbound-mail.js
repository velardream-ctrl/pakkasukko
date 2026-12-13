import {convert} from 'html-to-text';

const address='dedmoroz@pakkasukko.velardream.com';
const textEncoder=new TextEncoder();
const decode=value=>Uint8Array.from(atob(value),char=>char.charCodeAt(0));
const mailbox=value=>{
 const raw=String(value??'').trim();
 return (raw.match(/<([^<>]+)>$/)?.[1]||raw).trim().toLowerCase();
};
const forMailbox=mail=>[mail?.to,mail?.cc,mail?.bcc].some(list=>Array.isArray(list)&&list.some(value=>mailbox(value)===address));

async function validSignature(req,body,secret){
 const id=req.headers.get('svix-id'), stamp=req.headers.get('svix-timestamp'), sig=req.headers.get('svix-signature');
 if(!id||!stamp||!/^\d{1,12}$/.test(stamp)||Math.abs(Date.now()/1000-Number(stamp))>300||!sig||!secret.startsWith('whsec_'))return false;
 try{
  const key=await crypto.subtle.importKey('raw',decode(secret.slice(6)),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  for(const entry of sig.split(/\s+/).slice(0,8)){
   const [version,value]=entry.split(',');
   if(version!=='v1'||!value)continue;
   try{if(await crypto.subtle.verify('HMAC',key,decode(value),textEncoder.encode(id+'.'+stamp+'.'+body)))return true;}catch{}
  }
 }catch{}
 return false;
}

async function smallBody(req){
 const reader=req.body?.getReader();
 if(!reader)return '';
 const decoder=new TextDecoder();
 let text='',size=0;
 while(true){
  const {done,value}=await reader.read();
  if(done)return text+decoder.decode();
  size+=value.byteLength;
  if(size>65536){await reader.cancel();return null;}
  text+=decoder.decode(value,{stream:true});
 }
}

export async function receiveMail(req,env,reply,fail,fetchMail=(...args)=>fetch(...args)){
 if(!env.DB||!env.RESEND_INBOUND_API_KEY||!env.RESEND_INBOUND_WEBHOOK_SECRET)return fail('Приём почты не настроен.',503);
 const raw=await smallBody(req);
 if(raw===null)return fail('Слишком большой запрос.',413);
 if(!await validSignature(req,raw,env.RESEND_INBOUND_WEBHOOK_SECRET))return fail('Недействительная подпись.',401);
 let event;
 try{event=JSON.parse(raw);}catch{return fail('Недействительное уведомление.',400);}
 if(event?.type!=='email.received'||!forMailbox(event.data))return reply({ok:true});
 const sourceId=String(event.data?.email_id??'');
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(sourceId))return fail('Недействительный идентификатор.',400);
 const id='resend:'+sourceId.toLowerCase();
 const found=await env.DB.prepare('SELECT id FROM inbound_mail_receipts WHERE id=?').bind(id).first();
 if(found)return reply({ok:true});
 let message;
 try{
  const resp=await fetchMail('https://api.resend.com/emails/receiving/'+encodeURIComponent(sourceId),{
   headers:{Authorization:'Bearer '+env.RESEND_INBOUND_API_KEY,'User-Agent':'Pakkasukko/1.0',Accept:'application/json'},
   redirect:'manual',signal:AbortSignal.timeout(10000)
  });
  if(!resp.ok)return fail('Не удалось получить письмо из Resend (HTTP '+resp.status+').',502);
  message=await resp.json();
 }catch(error){
  console.warn('Pakkasukko inbound Resend request failed:',error?.name||'Error');
  return fail('Не удалось получить письмо: сбой соединения или ответа Resend.',502);
 }
 if(message?.id!==sourceId||!forMailbox(message))return fail('Получатель письма не совпадает.',400);
 const from=String(message.from??'').replace(/[\r\n]/g,' ').slice(0,320);
 const subject=String(message.subject??'').replace(/[\r\n]/g,' ').trim().slice(0,300)||'(без темы)';
 const html=String(message.html??'');
 const body=(String(message.text??'').trim()||convert(html.slice(0,250000),{wordwrap:false,selectors:[
  {selector:'img',format:'skip'},{selector:'a',options:{ignoreHref:true}},
  {selector:'style',format:'skip'},{selector:'script',format:'skip'}
 ]})).replace(/\u0000/g,'').trim();
 const attachmentCount=Math.max(Array.isArray(message.attachments)?message.attachments.length:0,Array.isArray(event.data.attachments)?event.data.attachments.length:0);
 const stored=(body.slice(0,50000)||'(без текста)')+(body.length>50000?'\n\nПродолжение доступно в Resend.':'');
 const receiptTime=Date.parse(String(message.created_at??''));
 const now=new Date().toISOString();
 const created=Number.isFinite(receiptTime)?new Date(receiptTime).toISOString():now;
 await env.DB.batch([
  env.DB.prepare("INSERT INTO messages(id,name,contact,message,status,created_at) SELECT ?,?,?,?,'unread',? WHERE NOT EXISTS (SELECT 1 FROM inbound_mail_receipts WHERE id=?) ON CONFLICT(id) DO NOTHING").bind(id,'Письмо на почту Деда Мороза',from,stored,created,id),
  env.DB.prepare('INSERT INTO mailbox_meta(message_id,subject,attachment_count) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?) ON CONFLICT(message_id) DO NOTHING').bind(id,subject,attachmentCount,id),
  env.DB.prepare('INSERT INTO inbound_mail_receipts(id,received_at) VALUES(?,?) ON CONFLICT(id) DO NOTHING').bind(id,now)
 ]);
 return reply({ok:true});
}
