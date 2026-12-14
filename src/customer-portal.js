import {confirmCustomerAcknowledgement,readCustomerAcknowledgement} from './customer-acknowledgement.js';
import {latestCashReceipt,cashReceiptPdf,receiptNumber} from './cash-receipts.js';
import {readBookingPrice} from './customer-price.js';
import {siteUrl} from './request-email.js';
import {correctDeclinedWish,listWishProposals,reviewWishProposal,submitWishProposal,wishWindow} from './customer-wishes.js';

const linkAge=15*60*1000, inviteAge=48*60*60*1000, sessionAge=7*24*60*60*1000;
const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=(kind,value)=>crypto.subtle.digest('SHA-256',new TextEncoder().encode('pakkasukko-portal:'+kind+':'+value)).then(b=>hex(new Uint8Array(b)));
const validToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const validId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const portalEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim())?value.trim().toLowerCase():'';
const cookieName='pakkasukko_customer';
const cookie=(value,maxAge)=>cookieName+'='+value+'; Path=/api/customer; Max-Age='+maxAge+'; Secure; HttpOnly; SameSite=Strict';
function tokenFromCookie(req){
 return (req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
}
async function account(req,db){
 const token=tokenFromCookie(req);
 if(!validToken(token))return null;
 return db.prepare('SELECT email FROM portal_sessions WHERE digest=? AND expires>?').bind(await digest('session',token),Date.now()).first();
}

// Explicitly opt in only requests confirmed with the recipient's link. A linked group
// is visible only to the same verified email and only within its server-created group ID.
const verifiedFor=alias=>`(
 EXISTS(SELECT 1 FROM booking_receipt_mail verified WHERE verified.booking_id=${alias}.id AND verified.stage='confirmed')
 OR EXISTS(SELECT 1 FROM portal_verified_bookings proof WHERE proof.booking_id=${alias}.id AND proof.email=lower(trim(${alias}.email)))
)`;
const owns=`lower(trim(b.email))=? AND (
 ${verifiedFor('b')}
 OR EXISTS(SELECT 1 FROM booking_quotes other JOIN bookings related ON related.id=other.booking_id
  WHERE lower(trim(related.email))=lower(trim(b.email)) AND ${verifiedFor('related')}
  AND json_extract(other.snapshot,'$.groupId')=json_extract(q.snapshot,'$.groupId'))
)`;
const programName="CASE b.service WHEN 'home' THEN 'Сказка для всей семьи' WHEN 'gift' THEN 'Дед Мороз у порога' WHEN 'event' THEN 'Большое новогоднее шоу' ELSE b.service END AS service";
const bookingTables=` FROM bookings b JOIN slots s ON s.id=b.slot_id
 LEFT JOIN booking_details d ON d.booking_id=b.id LEFT JOIN booking_quotes q ON q.booking_id=b.id
 LEFT JOIN portal_original_times origin ON origin.booking_id=b.id`;
async function hasOrders(db,email){
 return db.prepare('SELECT 1 AS yes'+bookingTables+' WHERE '+owns+' LIMIT 1').bind(email).first();
}
export async function beginPortalLogin(env,email,mac,send,{reuseActive=false}={}){
 if(!await hasOrders(env.DB,email))return;
 const addressHash=await mac(env.SESSION_SECRET,'portal-mail-rate:'+email);
 const time=Date.now(), stamp=new Date(time).toISOString(), since=new Date(time-3600000).toISOString();
 const activeLink='SELECT 1 FROM portal_login_links WHERE email=? AND booking_id IS NULL AND expires>?';
 if(reuseActive&&await env.DB.prepare(activeLink).bind(email,time).first())return;
 const limited=await env.DB.prepare(`INSERT INTO attempts(kind,ip_hash,created_at)
  SELECT 'portal-mail',?,? WHERE (SELECT COUNT(*) FROM attempts WHERE kind='portal-mail' AND ip_hash=? AND created_at>=?)<3`)
  .bind(addressHash,stamp,addressHash,since).run();
 if(!limited.meta.changes)return;
 const token=random(), hashed=await digest('link',token);
 const insert=reuseActive
  ?env.DB.prepare('INSERT INTO portal_login_links(digest,email,expires) SELECT ?,?,? WHERE NOT EXISTS('+activeLink+')').bind(hashed,email,time+linkAge,email,time)
  :env.DB.prepare('INSERT INTO portal_login_links(digest,email,expires) VALUES(?,?,?)').bind(hashed,email,time+linkAge);
 const results=await env.DB.batch([
  env.DB.prepare('DELETE FROM portal_login_links WHERE digest IN (SELECT digest FROM portal_login_links WHERE expires<=? LIMIT 100)').bind(time),
  env.DB.prepare('DELETE FROM portal_sessions WHERE digest IN (SELECT digest FROM portal_sessions WHERE expires<=? LIMIT 100)').bind(time),
  insert
 ]);
 if(reuseActive&&!results[2].meta.changes)return;
 const url=siteUrl+'/my-orders#'+token;
 try{
  await send(env,email,'Pakkasukko · Ссылка для входа в «Мои заявки»',[
   'Откройте ссылку и нажмите «Войти». Она действует 15 минут и сработает один раз.',
   url,'Если вы не запрашивали вход, проигнорируйте это письмо.'
  ].join('\n\n'));
 }catch{
  await env.DB.prepare('DELETE FROM portal_login_links WHERE digest=?').bind(hashed).run();
  console.warn('Pakkasukko portal sign-in mail was not accepted');
 }
}
export async function inviteToPortal(req,env,{parse,reply,fail,send,limit}){
 const {id}=await parse(req);
 if(!validId(id))return fail('Заявка не найдена.',404);
 const row=await env.DB.prepare(`SELECT b.email,${verifiedFor('b')} AS verified
  FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
  WHERE b.id=? AND b.status IN ('pending','confirmed') AND d.final_status IS NULL`).bind(id).first();
 const email=portalEmail(row?.email);
 if(!email)return fail('У заявки нет доступного клиентского email.',409);
 if(row.verified)return fail('Email по этой заявке уже подтверждён. Клиент может запросить ссылку для входа в «Моих заявках».',409);
 if(!await limit(req,env,'portal-owner-invite',15,60))return fail('Слишком много приглашений. Попробуйте позже.',429);
 const token=random(), hashed=await digest('link',token), now=Date.now();
 // One outstanding invitation per booking. An active accepted invitation is not
 // replaced by a double click. Failed delivery releases the invitation right away.
 const q=await env.DB.prepare(`INSERT INTO portal_login_links(digest,email,expires,booking_id)
  SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM portal_login_links WHERE booking_id=? AND expires>?)`)
  .bind(hashed,email,now+inviteAge,id,id,now).run();
 if(!q.meta.changes)return fail('Приглашение уже отправлено; ссылка действует 48 часов.',409);
 const url=siteUrl+'/my-orders#'+token;
 try{
  await send(env,email,'Pakkasukko · Приглашение в «Мои заявки»',[
   'Здравствуйте! Для вашей заявки на Деда Мороза доступен личный кабинет Pakkasukko.',
   'Подтвердите адрес электронной почты: откройте ссылку и нажмите «Войти в “Мои заявки”». Ссылка одноразовая и действует 48 часов.',
   url,'В кабинете можно посмотреть заявку, добавить пожелания и прочитать инструкции по встрече Деда Мороза. Вход не меняет дату, время или статус визита. Если вы не оставляли заявку, проигнорируйте письмо.'
  ].join('\n\n'));
  return reply({ok:true});
 }catch{
  await env.DB.prepare('DELETE FROM portal_login_links WHERE digest=?').bind(hashed).run();
  return fail('Почтовый сервис не подтвердил отправку приглашения.',502);
 }
}
export async function redeemPortalLink(db,token){
 if(!validToken(token))return null;
 const old=await digest('link',token), resume=random(), fresh=await digest('session',resume);
 const t=Date.now();
 const changed=await db.batch([
  db.prepare(`INSERT INTO portal_verified_bookings(booking_id,email,verified_at)
   SELECT b.id,l.email,? FROM portal_login_links l JOIN bookings b ON b.id=l.booking_id
   LEFT JOIN booking_details d ON d.booking_id=b.id WHERE l.digest=? AND l.expires>? AND lower(trim(b.email))=l.email
   AND b.status IN ('pending','confirmed') AND d.final_status IS NULL
   ON CONFLICT(booking_id) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at`)
   .bind(new Date(t).toISOString(),old,t),
  db.prepare(`INSERT INTO portal_sessions(digest,email,expires)
   SELECT ?,l.email,? FROM portal_login_links l WHERE l.digest=? AND l.expires>?
   AND (l.booking_id IS NULL OR EXISTS (SELECT 1 FROM portal_verified_bookings p JOIN bookings b ON b.id=p.booking_id
    LEFT JOIN booking_details d ON d.booking_id=b.id WHERE p.booking_id=l.booking_id AND p.email=l.email
    AND lower(trim(b.email))=l.email AND b.status IN ('pending','confirmed') AND d.final_status IS NULL))`)
   .bind(fresh,t+sessionAge,old,t),
  db.prepare(`INSERT INTO portal_account_activity(email,signed_in_at)
   SELECT l.email,? FROM portal_login_links l WHERE l.digest=? AND EXISTS(SELECT 1 FROM portal_sessions WHERE digest=?)
   ON CONFLICT(email) DO UPDATE SET signed_in_at=MAX(signed_in_at,excluded.signed_in_at)`)
   .bind(new Date(t).toISOString(),old,fresh),
  db.prepare('DELETE FROM portal_login_links WHERE digest=?').bind(old)
 ]);
 return changed[1]?.meta.changes===1?resume:null;
}
export async function portalOrders(db,email,pageValue){
 const page=Number(pageValue)||1, safePage=Math.max(1,Math.min(1000,Math.floor(page)));
 const rows=await db.prepare(`SELECT b.id,${programName},b.status,d.final_status,s.start_at,b.created_at`+bookingTables+
  ' WHERE '+owns+' ORDER BY b.created_at DESC,b.id DESC LIMIT 26 OFFSET ?').bind(email,(safePage-1)*25).all();
 const list=rows.results||[];
 return {orders:list.slice(0,25),hasMore:list.length>25,page:safePage};
}
async function customerGiftState(db,id){
 const gift=await db.prepare(`SELECT a.code,c.expires,r.redeemed_at,
  (a.expires_unix>unixepoch('now') AND c.state='gifted' AND b.status='confirmed'
    AND COALESCE(d.final_status,'')<>'cancelled') AS active,
  (a.code IS NULL AND b.status='pending' AND d.final_status IS NULL
    AND NOT EXISTS(SELECT 1 FROM booking_quotes q WHERE q.booking_id=b.id
     AND json_extract(q.snapshot,'$.prepayment.amount')>0)) AS pending
  FROM bookings b LEFT JOIN booking_bonuses a ON a.source_booking_id=b.id
  LEFT JOIN gift_codes c ON c.code=a.code LEFT JOIN gift_redemptions r ON r.code=a.code
  LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.id=?`).bind(id).first();
 return {bonus:gift?.active&&!gift.redeemed_at?{code:gift.code,expires:gift.expires}:null,
  bonus_used_at:gift?.redeemed_at||null,friend_gift_pending:Boolean(gift?.pending)};
}
async function portalOrder(db,email,id){
 if(!validId(id))return null;
 // Allowlist only contact data supplied by the customer and public status. Neither
 // owner notes, program prep fields, payment data, nor quote JSON are returned.
 const row=await db.prepare(`SELECT b.id,b.name,${programName},b.status,d.final_status,b.phone,b.email,b.city,b.address,b.message,b.created_at,
  s.start_at,s.end_at,COALESCE(origin.requested_start,(SELECT old_start FROM booking_moves WHERE booking_id=b.id ORDER BY created_at,id LIMIT 1),s.start_at) AS requested_start,
  COALESCE(origin.requested_end,(SELECT old_end FROM booking_moves WHERE booking_id=b.id ORDER BY created_at,id LIMIT 1),s.end_at) AS requested_end,
  (SELECT CASE WHEN json_extract(snapshot,'$.performerCast')='duo' THEN 'Дед Мороз и Снегурочка' WHEN json_extract(snapshot,'$.performerCast') IS NOT NULL THEN 'Дед Мороз' ELSE NULL END FROM booking_quotes WHERE booking_id=b.id) AS cast,
  (SELECT json_extract(snapshot,'$.durationMinutes') FROM booking_quotes WHERE booking_id=b.id) AS duration_minutes
  `+bookingTables+' WHERE b.id=? AND '+owns).bind(id,email).first();
 if(!row)return null;
 const cash=await latestCashReceipt(db,id);
 return {...row,...await customerGiftState(db,id),
  cash_receipt:cash?{number:receiptNumber(cash.number)}:null,price:await readBookingPrice(db,id),notes:await orderNotes(db,id),
  wish_window:wishWindow(row.start_at,row.status,row.final_status),wish_proposals:await listWishProposals(db,id),
  visit_acknowledgement:row.status==='confirmed'&&row.final_status==='completed'?await readCustomerAcknowledgement(db,id):null};
}
async function orderNotes(db,id,ownerView=false){
 const rows=await db.prepare(`SELECT n.id,n.author,n.kind,COALESCE(p.body,r.body,n.body) AS body,n.created_at,
 COALESCE(p.reviewed_at,r.edited_at) AS edited_at,COALESCE(r.version,0) AS version,
 CASE WHEN a.version=COALESCE(r.version,0) THEN a.acknowledged_at END AS acknowledged_at,
 CASE WHEN m.version=COALESCE(r.version,0) THEN m.state END AS mail_state
 FROM portal_order_notes n LEFT JOIN portal_note_acknowledgements a ON a.note_id=n.id
 LEFT JOIN portal_note_mail m ON m.note_id=n.id LEFT JOIN portal_note_revisions r ON r.version=(
 SELECT version FROM portal_note_revisions WHERE note_id=n.id ORDER BY version DESC LIMIT 1
 ) LEFT JOIN portal_wish_proposals p ON p.id=(
 SELECT id FROM portal_wish_proposals WHERE note_id=n.id AND status='approved' ORDER BY reviewed_at DESC,rowid DESC LIMIT 1
 ) WHERE n.booking_id=? ORDER BY n.created_at,n.id LIMIT 160`).bind(id).all();
 return (rows.results||[]).map(({mail_state,...note})=>ownerView?{...note,mail_state}:note);
}
function readNote(value){
 const body=typeof value==='string'?value.trim():'';
 return body&&body.length<=2000&&!body.includes('\u0000')?body:'';
}
async function newNote(db,booking,kind,body){
 const noteId=crypto.randomUUID();
 const result=await db.prepare(`INSERT INTO portal_order_notes(id,booking_id,author,kind,body,created_at)
  SELECT ?,b.id,'owner',?,?,? FROM bookings b
  WHERE b.id=? AND (SELECT COUNT(*) FROM portal_order_notes WHERE booking_id=b.id AND author='owner')<80`)
  .bind(noteId,kind,body,new Date().toISOString(),booking).run();
 return result.meta.changes===1?noteId:null;
}

async function notifyOwnerNote(db,env,send,id,noteId,version){
 if(!env||!send)return;
 const target=await db.prepare(`SELECT b.email FROM bookings b
  LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.id=?
  AND b.status IN ('pending','confirmed') AND d.final_status IS NULL AND `+verifiedFor('b')).bind(id).first();
 const to=portalEmail(target?.email);
 let state='skipped';
 if(to){
  try{
   await send(env,to,'Pakkasukko · Обновление по вашей заявке № '+id.slice(0,8).toUpperCase(),
    'Здравствуйте! В личном кабинете Pakkasukko появилось новое дополнение или изменились инструкции по вашей заявке.\n\nОткрыть «Мои заявки»: '+siteUrl+'/my-orders?order='+id+'\n\nЕсли вы вышли из кабинета, запросите новую ссылку на тот же email. Подробности доступны только в кабинете.');
   state='sent';
  }catch{state='failed';}
 }
 await db.prepare(`INSERT INTO portal_note_mail(note_id,version,state)
  SELECT id,?,? FROM portal_order_notes WHERE id=?
  ON CONFLICT(note_id) DO UPDATE SET version=excluded.version,state=excluded.state WHERE excluded.version>=portal_note_mail.version`)
  .bind(version,state,noteId).run();
}
async function ownerActivity(db,id){
 const data=await db.prepare(`SELECT a.signed_in_at,o.opened_at,
 (SELECT MAX(s.expires) FROM portal_sessions s WHERE s.email=lower(trim(b.email)) AND s.expires>?) AS active_session_expires
 FROM bookings b
 LEFT JOIN portal_account_activity a ON a.email=lower(trim(b.email))
 LEFT JOIN portal_order_opened o ON o.booking_id=b.id WHERE b.id=? AND `+verifiedFor('b')).bind(Date.now(),id).first();
 if(!data)return {signed_in_at:null,opened_at:null};
 const fallback=data.active_session_expires?new Date(data.active_session_expires-sessionAge).toISOString():null;
 return {signed_in_at:data.signed_in_at||fallback,opened_at:data.opened_at};
}

export async function customerAPI(req,env,ctx,url,{parse,reply,fail,mac,send,limit}){
 const path=url.pathname;
 const method=req.method;
 if(!env.DB)return fail('Личный кабинет временно недоступен.',503);
 if(path==='/api/customer/request-link'&&method==='POST'){
  const {email:input}=await parse(req);
  const email=portalEmail(input);
  if(!email)return fail('Укажите действительный email.');
  if(await limit(req,env,'portal-link',8,60)){
   ctx.waitUntil(beginPortalLogin(env,email,mac,send).catch(()=>console.warn('Pakkasukko portal sign-in link could not be generated')));
  }
  return reply({ok:true});
 }
 if(path==='/api/customer/redeem'&&method==='POST'){
  if(!await limit(req,env,'portal-redeem',18,30))return fail('Слишком много попыток. Попробуйте позже.',429);
  const {token}=await parse(req);
  const session=await redeemPortalLink(env.DB,token);
  return session?reply({ok:true},200,{'Set-Cookie':cookie(session,sessionAge/1000)}):
   fail('Ссылка уже использована или срок истёк. Запросите новую.',400);
 }
 if(path==='/api/customer/logout'&&method==='POST'){
  const token=tokenFromCookie(req);
  if(validToken(token))await env.DB.prepare('DELETE FROM portal_sessions WHERE digest=?').bind(await digest('session',token)).run();
  return reply({ok:true},200,{'Set-Cookie':cookie('',0)});
 }
 const current=await account(req,env.DB);
 if(!current)return fail('Войдите по ссылке из письма.',401);
 if(path==='/api/customer/orders'&&method==='GET')return reply({...await portalOrders(env.DB,current.email,url.searchParams.get('page')),account_email:current.email});
 if(path==='/api/customer/order'&&method==='GET'){
  const row=await portalOrder(env.DB,current.email,url.searchParams.get('id'));
  if(!row)return fail('Заявка не найдена.',404);
  await env.DB.prepare(`INSERT INTO portal_order_opened(booking_id,opened_at) VALUES(?,?)
   ON CONFLICT(booking_id) DO UPDATE SET opened_at=MAX(opened_at,excluded.opened_at)`).bind(row.id,new Date().toISOString()).run();
  return reply({order:row});
 }
 // The live read does not mark the order as opened, send mail, or modify anything.
 if(path==='/api/customer/order-communication'&&method==='GET'){
  const id=url.searchParams.get('id');
  const booking=validId(id)&&await env.DB.prepare('SELECT s.start_at,b.status,d.final_status'+bookingTables+' WHERE b.id=? AND '+owns).bind(id,current.email).first();
  if(!booking)return fail('Заявка не найдена.',404);
  const [notes,wish_proposals]=await Promise.all([orderNotes(env.DB,id),listWishProposals(env.DB,id)]);
  return reply({...booking,notes,wish_proposals,wish_window:wishWindow(booking.start_at,booking.status,booking.final_status)});
 }
 if(path==='/api/customer/acknowledge-note'&&method==='POST'){
  const {id,noteId,version}=await parse(req);
  if(!validId(id)||!validId(noteId)||!Number.isSafeInteger(version)||version<0)return fail('Уточнение не найдено.');
  const result=await env.DB.prepare(`INSERT INTO portal_note_acknowledgements(note_id,version,acknowledged_at)
   SELECT n.id,?,? FROM portal_order_notes n WHERE n.id=? AND n.booking_id=? AND n.author='owner'
   AND COALESCE((SELECT MAX(version) FROM portal_note_revisions WHERE note_id=n.id),0)=?
   AND EXISTS(SELECT 1`+bookingTables+` WHERE b.id=n.booking_id AND `+owns+`)
   ON CONFLICT(note_id) DO UPDATE SET version=excluded.version,acknowledged_at=CASE
    WHEN excluded.version=portal_note_acknowledgements.version THEN portal_note_acknowledgements.acknowledged_at ELSE excluded.acknowledged_at END`)
   .bind(version,new Date().toISOString(),noteId,id,version,current.email).run();
  if(!result.meta.changes)return fail('Дополнение недоступно или уже изменилось. Откройте заявку заново.',409);
  return reply({ok:true});
 }
 if(path==='/api/customer/cash-receipt/pdf'&&method==='GET'){
  const id=url.searchParams.get('id');
  if(!validId(id)||!await env.DB.prepare('SELECT 1'+bookingTables+' WHERE b.id=? AND '+owns).bind(id,current.email).first())
   return fail('Квитанция не найдена.',404);
  const receipt=await latestCashReceipt(env.DB,id);
  return receipt?cashReceiptPdf(receipt,env,url.origin,id):fail('Квитанции ещё нет.',404);
 }
 if(path==='/api/customer/order-price'&&method==='GET'){
  const id=url.searchParams.get('id');
  if(!validId(id)||!await env.DB.prepare('SELECT 1'+bookingTables+' WHERE b.id=? AND '+owns).bind(id,current.email).first())
   return fail('Заявка не найдена.',404);
  const price=await readBookingPrice(env.DB,id);
  return price?reply({price,...await customerGiftState(env.DB,id)}):fail('Заявка не найдена.',404);
 }
 if(path==='/api/customer/acknowledge-visit'&&method==='POST'){
  const data=await parse(req);
  if(!validId(data?.id)||data?.acknowledged!==true)return fail('Подтвердите отметку о визите явно.');
  const ack=await confirmCustomerAcknowledgement(env.DB,{id:data.id,email:current.email,bookingTables,owns});
  return ack?reply({visit_acknowledgement:ack}):fail('Подтверждение доступно только по завершённому визиту из ваших заявок.',404);
 }
 if(path==='/api/customer/add-note'&&method==='POST'){
  const data=await parse(req);
  const body=readNote(data?.body);
  const noteId=data?.noteId??null;
  if(!validId(data?.id)||!body||(noteId!==null&&!validId(noteId)))return fail('Напишите пожелание (до 2000 символов).');
  const booking=await env.DB.prepare('SELECT s.start_at,b.status,d.final_status'+bookingTables+' WHERE b.id=? AND '+owns).bind(data.id,current.email).first();
  if(!booking)return fail('Заявка не найдена.',404);
  if(!wishWindow(booking.start_at,booking.status,booking.final_status).can_edit)
   return fail('Онлайн-уточнения закрыты. Если визит ещё впереди сегодня, свяжитесь напрямую с Дедом Морозом.',409);
  if(!await limit(req,env,'portal-note',12,60))return fail('Слишком много сообщений. Попробуйте позже.',429);
  if(!await submitWishProposal(env.DB,{id:data.id,noteId,body},current.email,bookingTables,owns))
   return fail('Не удалось отправить. Проверьте срок и нет ли уже правки на согласовании.',409);
  return reply({ok:true,status:'pending'},201);
 }
 return fail('Действие недоступно.',404);
}

export async function ownerPortalNotes(req,db,url,{parse,reply,fail,env,send}){
 if(!['GET','POST','PATCH'].includes(req.method))return fail('Действие недоступно.',405);
 const input=req.method==='GET'?null:await parse(req);
 const id=input?.id||url.searchParams.get('id');
 if(!validId(id)||!await db.prepare('SELECT 1 FROM bookings WHERE id=?').bind(id).first())return fail('Заявка не найдена.',404);
 const response=async()=>({notes:await orderNotes(db,id,true),wishProposals:await listWishProposals(db,id,true),activity:await ownerActivity(db,id)});
 if(req.method==='GET')return reply(await response());
 if(req.method==='POST'&&input?.action==='correct-declined-wish'){
  if(!validId(input.proposalId))return fail('Выберите отклонённое пожелание.');
  if(!await correctDeclinedWish(db,id,input.proposalId))
   return fail('Отказ уже исправлен, есть более новая правка или заявка закрыта. Обновите переписку.',409);
  return reply(await response());
 }
 if(req.method==='POST'&&input?.action==='review-wish'){
  const {proposalId,decision}=input;
  if(!validId(proposalId)||!['approved','declined'].includes(decision))return fail('Выберите решение по пожеланию.');
  if(!await reviewWishProposal(db,id,proposalId,decision))return fail('Решение уже принято или заявка закрыта.',409);
  return reply(await response());
 }
 if(req.method==='PATCH'){
  const {noteId,version}=input||{};
  const body=readNote(input?.body);
  if(!validId(noteId)||!Number.isSafeInteger(version)||version<0||!body)return fail('Напишите текст дополнения (до 2000 символов).');
  const current=await db.prepare(`SELECT COALESCE(r.body,n.body) AS body,COALESCE(r.version,0) AS version
   FROM portal_order_notes n LEFT JOIN portal_note_revisions r ON r.version=(SELECT MAX(version)
   FROM portal_note_revisions WHERE note_id=n.id) WHERE n.id=? AND n.booking_id=? AND n.author='owner'`)
   .bind(noteId,id).first();
  if(current?.body===body&&current.version===version)return reply(await response());
  const result=await db.prepare(`INSERT INTO portal_note_revisions(note_id,body,edited_at)
   SELECT n.id,?,? FROM portal_order_notes n WHERE n.id=? AND n.booking_id=? AND n.author='owner'
   AND COALESCE((SELECT MAX(version) FROM portal_note_revisions WHERE note_id=n.id),0)=?
   RETURNING version`)
   .bind(body,new Date().toISOString(),noteId,id,version).first();
  if(!result){
   const note=await db.prepare("SELECT 1 FROM portal_order_notes WHERE id=? AND booking_id=? AND author='owner'").bind(noteId,id).first();
   return note?fail('Запись уже изменилась в другом окне. Скопируйте свой текст, отмените правку и обновите переписку.',409):fail('Дополнение не найдено.',404);
  }
  await notifyOwnerNote(db,env,send,id,noteId,result.version);
  return reply(await response());
 }
 const kind=input?.kind;
 const body=readNote(input?.body);
 if(!['update','meeting'].includes(kind)||!body)return fail('Выберите тип дополнения и напишите текст (до 2000 символов).');
 const noteId=await newNote(db,id,kind,body);
 if(!noteId)return fail('Достигнут лимит дополнений для заявки.',409);
 await notifyOwnerNote(db,env,send,id,noteId,0);
 return reply(await response(),201);
}
