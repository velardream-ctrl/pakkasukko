import {interviewTextDefaults,validateInterviewText,defaultInterviewVideoId,parseInterviewVideo,interviewVideoUrl} from '../docs/interview-copy.js';
import {displayRouteCities,routeCities} from '../docs/route-cities.js';
import {openPublicPageToSearch,publicSearchPage,searchDiscovery} from './public-search.js';
import {ownerCashReceipt} from './cash-receipts.js';
import {ownerBookingPrice} from './customer-price.js';
import {ownerTripGroup} from './trip-cost.js';
import {receiveMail} from './inbound-mail.js';
import {customerAPI,ownerPortalNotes,inviteToPortal,beginPortalLogin,portalEmail} from './customer-portal.js';
import {listMailbox,mailDetail,mailAction,markAllRead,unreadCount,saveSent,mailFiles} from './mailbox.js';
import {requestEmail,siteUrl} from './request-email.js';
import {dispatchReceipt,receiptStatusSql,bookingLinkKey} from './booking-receipt-mail.js';
import {readPublicReviews,reviewsAdmin} from './reviews.js';
import {santaLetterEmail} from './santa-letter.js';
import {emailValid,phoneValid} from '../docs/booking-validation.js';
import {applyDecember2026} from './december-2026.js';
import {decemberSlotAllowed,decemberNotice,earlyDecember,validReturnBy,normalizeDecemberReturnBy} from '../docs/december-availability.js';
import {CalendarLive,calendarMutation,connectCalendar,notifyCalendar} from './calendar-live.js';
export {CalendarLive};
import {confirmBookingWithBonus,issueBookingBonus} from './booking-bonus.js';
import {availableGiftCode,giftAdmin} from './gift-codes.js';
import {discountVisit} from '../docs/gift-codes.js';
import {distanceSettings,saveDistanceSettings,lookupDistance} from './city-distance.js';
import {approvedCity,validCityQuery,validPin,pinLink} from '../docs/city-distance.js';
import {applyIntroCopy} from './intro-copy.js';
import {applyCompetitiveTariffs,applyDoorstepTariffs} from './competitive-tariffs.js';
import {bankProfile,autoAdvanceDocument,advanceStatements,expireBankHolds,publicAdvance,createAdvanceAccess} from './automatic-advance.js';
import {ownerFinance} from './finance-archive.js';
import {billing} from './billing.js';
import {prepaymentsAPI} from './prepayment-api.js';
import {stripeAdmin,stripeWebhook} from './stripe.js';
import {serviceCard,deliveryConfig,earliestDelivery} from '../docs/video-service.js';
import {defaultFare,validFare,prices,quote,describe,visitQuote,euros,performanceRows,performanceChoice,prepaymentForVisit,bookingPaymentMode} from '../docs/fares.js';
import {mediaAPI} from './media.js';
import {musicAPI} from './music.js';
import {reschedule} from './reschedule.js';
import {published,editorAPI} from './editor.js';
import {DEFAULT_CONTENT,clean,normalizeContent,validStamp,addMinutes,validateBooking,csvCell} from './validation.js';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow'};
const reply=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...extra}});
const fail=(message,status=400)=>reply({error:message},status);
const now=()=>new Date().toISOString();
const bookingCredentials=env=>Boolean(env.DB&&env.TURNSTILE_SECRET&&env.TURNSTILE_SITE_KEY&&env.OWNER_EMAIL&&env.FROM_EMAIL&&env.RESEND_API_KEY);
async function setting(env,key){
 if(!env.DB)return '';
 const row=await env.DB.prepare('SELECT value FROM booking_settings WHERE key=?').bind(key).first();
 return row?.value||'';
}
function settingWrite(env,key,value){
 return env.DB.prepare('INSERT INTO booking_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,value);
}
async function setSetting(env,key,value){
 await settingWrite(env,key,value).run();
}
async function decemberReturnBy(env){
 const raw=await setting(env,'december_return_by');
 let saved=null;try{saved=JSON.parse(raw||'null');}catch{}
 return normalizeDecemberReturnBy(saved);
}
const giftWorkshopDefaults={
 enabled:true,
 title:'Подарите встречу с Дедом Морозом',
 description:'Подарочный сертификат на поздравление с песнями, играми и встречей у ёлки.',
 button:'Выбрать сертификат'
};
async function giftWorkshopSettings(env){
 const saved=await setting(env,'gift_workshop');
 return saved?{...giftWorkshopDefaults,...JSON.parse(saved)}:giftWorkshopDefaults;
}
async function interviewVisible(env){
 const saved=await setting(env,'homepage_interview');
 return saved===''||saved==='1';
}
async function interviewCopy(env){
 const saved=await setting(env,'homepage_interview_text');
 try{return validateInterviewText(JSON.parse(saved))||interviewTextDefaults;}catch{return interviewTextDefaults;}
}
async function interviewVideo(env){
 const saved=await setting(env,'homepage_interview_video');
 return interviewVideoUrl(/^[A-Za-z0-9_-]{11}$/.test(saved)?saved:defaultInterviewVideoId);
}
async function fareSettings(env){
 const saved=await setting(env,'travel_fare');
 return saved?JSON.parse(saved):defaultFare;
}
async function selectedPublicCities(env){
 const saved=await setting(env,'public_route_cities');
 if(!saved)return null;
 try{const value=JSON.parse(saved);return Array.isArray(value)&&value.every(city=>typeof city==='string')?value:null;}
 catch{return null;}
}
async function bookingState(env){
 const [enabled,mailTest,mailReceived,privacyConfirmed,autoVerification]=await Promise.all([
   setting(env,'enabled'),setting(env,'mail_test'),setting(env,'mail_received'),setting(env,'privacy_confirmed'),setting(env,'auto_booking_email_verification')
 ]);
 const missing=[];
 if(!env.DB)missing.push('Отдельная база D1');
 if(env.ACCEPT_BOOKINGS!=='true')missing.push('Разрешение приёма заявок в Worker');
 if(!env.TURNSTILE_SITE_KEY||!env.TURNSTILE_SECRET)missing.push('Ключи защиты Turnstile');
 if(!env.RESEND_API_KEY||!env.FROM_EMAIL||!env.OWNER_EMAIL)missing.push('Почта Resend и адреса отправителя/владельца');
 if(!mailTest)missing.push('Тест отправки уведомления');
 if(mailReceived!=='true')missing.push('Подтверждение получения тестового письма');
 if(privacyConfirmed!=='true')missing.push('Подтверждение опубликованной политики конфиденциальности');
 const canEnable=missing.length===0;
 return {enabled:enabled==='true'&&canEnable,requested:enabled==='true',canEnable,missing,
   mailTestSent:Boolean(mailTest),mailReceived:mailReceived==='true',
   privacyConfirmed:privacyConfirmed==='true',autoEmailVerification:autoVerification!=='false',emailConfigured:Boolean(env.OWNER_EMAIL&&env.FROM_EMAIL&&env.RESEND_API_KEY),
   turnstileConfigured:Boolean(env.TURNSTILE_SITE_KEY&&env.TURNSTILE_SECRET)};
}
const fiNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
async function parse(req){const text=await req.text();if(text.length>40000)throw Error('Запрос слишком большой.');try{return JSON.parse(text);}catch{throw Error('Неверный формат JSON.');}}
async function mac(secret,body){const enc=new TextEncoder();const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(body)))).map(n=>n.toString(16).padStart(2,'0')).join('');}
function same(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let difference=0;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^b.charCodeAt(i);return difference===0;}
function session(req){return (req.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('pakkasukko_session='))?.slice('pakkasukko_session='.length)||'';}
// Authentication uses high-entropy opaque tokens. Bind session digests to the owner
// password, not the deployment-rotated key used by other Worker functions.
const ownerSessionDigest=(env,token)=>mac(env.ADMIN_PASSWORD,'pakkasukko-owner-session:v2:'+token);
async function adminOK(req,env){
 if(!env.ADMIN_PASSWORD||!env.SESSION_SECRET)return false;const token=session(req);if(!/^[a-f0-9-]{72}$/.test(token))return false;
 const row=await env.DB.prepare('SELECT expires FROM sessions WHERE digest=?').bind(await ownerSessionDigest(env,token)).first();
 return Boolean(row?.expires>Date.now());
}
async function rateLimit(req,env,kind,count,minutes){
 const hash=await mac(env.SESSION_SECRET||'pakkasukko-rate-limit',req.headers.get('CF-Connecting-IP')||'local');
 const since=new Date(Date.now()-minutes*60000).toISOString();
 const result=await env.DB.prepare('INSERT INTO attempts(kind,ip_hash,created_at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM attempts WHERE kind=? AND ip_hash=? AND created_at>=?)<?').bind(kind,hash,now(),kind,hash,since,count).run();
 return Boolean(result.meta.changes);
}
async function human(token,req,env){if(!token||!env.TURNSTILE_SECRET)return false;const data=new FormData();data.set('secret',env.TURNSTILE_SECRET);data.set('response',token);const ip=req.headers.get('CF-Connecting-IP');if(ip)data.set('remoteip',ip);try{const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:data});return r.ok&&(await r.json()).success===true;}catch{return false;}}
async function getContent(env){if(!env.DB)return DEFAULT_CONTENT;const row=await env.DB.prepare("SELECT value FROM content WHERE key='site'").first();if(!row)return DEFAULT_CONTENT;try{return normalizeContent(JSON.parse(row.value));}catch{return DEFAULT_CONTENT;}}
const sendOwnerEmail=(env,subject,body)=>sendEmail(env,env.OWNER_EMAIL,subject,body);
async function sendEmail(env,to,subject,body,origin,options){
 if(!to||!env.FROM_EMAIL||!env.RESEND_API_KEY)throw Error('Почта Resend ещё не настроена');
 const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(origin?await santaLetterEmail(env,origin,{from:env.FROM_EMAIL,to:[to],subject,text:body},options):{from:env.FROM_EMAIL,to:[to],subject,text:body})});
 if(!r.ok)throw Error('Сервис почты не принял сообщение (HTTP '+r.status+')');
 return true;
}
async function emailOwner(env,subject,body){try{await sendOwnerEmail(env,subject,body);}catch(e){console.warn('Pakkasukko email notification failed:',e?.message);}}
function csv(rows,keys,filename){const lines=[keys.map(csvCell).join(';'),...rows.map(row=>keys.map(k=>csvCell(row[k])).join(';'))];return new Response('\uFEFF'+lines.join('\r\n'),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="'+filename+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
async function api(req,env,ctx,url){
 const path=url.pathname,method=req.method;
 if(path.startsWith('/api/customer/'))return customerAPI(req,env,ctx,url,{parse,reply,fail,mac,send:sendEmail,limit:rateLimit});
  if(path==='/api/stripe/webhook'&&method==='POST')return stripeWebhook(req,env,reply);
 if(path==='/api/mail/resend-inbound'&&method==='POST')return receiveMail(req,env,reply,fail);
 if(path.startsWith('/api/advance/'))return publicAdvance(req,env,url,reply,mac,same,emailOwner);
 if(path==='/api/trip'&&method==='GET')return billing(req,env,'share',reply);
 if(path.startsWith('/api/music/'))return musicAPI(req,env,path,reply,false);
 if(path.startsWith('/api/media/'))return mediaAPI(req,env,path,reply,false);
 if(path==='/api/health'&&method==='GET'){
   const state=await bookingState(env);
   return reply({project:'pakkasukko',databaseReady:Boolean(env.DB),mediaReady:Boolean(env.MEDIA),bookingsEnabled:state.enabled,environment:env.ENVIRONMENT||'preview'});
 }
 if(path==='/api/reviews'&&method==='GET')return reply({reviews:await readPublicReviews(env.DB)});
 if(path==='/api/public-config'&&method==='GET'){
   const state=await bookingState(env);
   const site=await published(env),content=await getContent(env);
   return reply({site,content,fares:await fareSettings(env),publicCities:await selectedPublicCities(env),services:prices(site,content),turnstileSiteKey:state.enabled?env.TURNSTILE_SITE_KEY:'',bookingsEnabled:state.enabled,distanceLookup:await distanceSettings(env),giftWorkshop:await giftWorkshopSettings(env),interviewEnabled:await interviewVisible(env),interviewText:await interviewCopy(env),interviewVideoUrl:await interviewVideo(env)});
 }
 if(path==='/api/gift-code'&&method==='POST'){
  if(!env.DB)return fail('Проверка кода временно недоступна.',503);
  if(!await rateLimit(req,env,'gift-code',20,60))return fail('Слишком много попыток.',429);
  const rule=await availableGiftCode(env.DB,(await parse(req)).code);
  return rule?reply({kind:rule.kind,value:rule.value}):fail('Код недействителен, просрочен или уже использован.',404);
 }
 if(path==='/api/distance'&&method==='POST'){
  if(!env.DB)return fail('Расчёт временно недоступен.',503);
  const {city,pin}=await parse(req);if(!validCityQuery(city)||pin&&!validPin(pin))return fail('Укажите город и точку в Финляндии.');
  if(!await rateLimit(req,env,'distance',10,60))return fail('Слишком много запросов.',429);
  return reply(await lookupDistance(env,city,await fareSettings(env),await distanceSettings(env),fetch,pin||null));
 }
 if(path==='/api/slots'&&method==='GET'){if(!env.DB)return reply({slots:[],timezone:'Europe/Helsinki'});await expireBankHolds(env.DB);const s=await env.DB.prepare(`SELECT id,start_at,end_at,CASE WHEN status='open' AND EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.slot_id=slots.id AND b.status IN('pending','confirmed') AND d.final_status IS NULL) THEN 'reserved' ELSE status END AS status FROM slots WHERE start_at>=? ORDER BY start_at LIMIT 1500`).bind(fiNow().slice(0,10)+'T00:00').all();const cutoffs=await decemberReturnBy(env);return reply({slots:(s.results||[]).map(slot=>({...slot,return_by:cutoffs[slot.start_at.slice(0,10)]??null})),timezone:'Europe/Helsinki'});}
 if(path==='/api/video-orders'&&method==='POST'){
   if(!(await bookingState(env)).enabled)return fail('Приём заявок пока не включён.',503);
   const b=await parse(req),site=await published(env),card=serviceCard(site,b.service),deliveryMode=deliveryConfig(site,b.service);
   if(!card||deliveryMode?.mode!=='delivery')return fail('Услуга не доступна для заказа по дате получения.',409);
   const delivery=clean(b.deliveryDate,10),name=clean(b.name,100),email=clean(b.email,150),phone=clean(b.phone,40),message=clean(b.message,1200);
   const key=clean(b.submissionKey,80);
   if(!/^[a-f0-9-]{36}$/.test(key))return fail('Обновите форму заявки.');
   const fingerprint=await mac(env.SESSION_SECRET,JSON.stringify({service:card.id,delivery,name,email,phone,message}));
   const previous=await env.DB.prepare('SELECT id,fingerprint,delivery_date FROM video_orders WHERE submission_key=?').bind(key).first();
   if(previous)return same(previous.fingerprint,fingerprint)?reply({id:previous.id,deliveryDate:previous.delivery_date},201):fail('Данные отправки изменились.',409);
   if(!validStamp(delivery+'T00:00')||delivery<earliestDelivery(fiNow().slice(0,10),deliveryMode.days))return fail('Услугу нужно заказать минимум за '+deliveryMode.days+' календарных дн. до получения.');
   if(name.length<2||!emailValid(email)||!phoneValid(phone))return fail('Укажите имя, действительный email и телефон.');
   if(!await human(clean(b.turnstileToken,2048),req,env))return fail('Пройдите проверку от спама.',403);
   if(!await rateLimit(req,env,'video-order',5,60))return fail('Слишком много запросов.',429);
   const id=crypto.randomUUID(),price=clean(prices(site,await getContent(env))[card.id]?.label,100)||'По запросу';
   const r=await env.DB.prepare("INSERT INTO video_orders(id,service_id,service,delivery_date,name,email,phone,message,price_label,created_at,submission_key,fingerprint) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(submission_key) DO NOTHING").bind(id,card.id,card.title,delivery,name,email,phone,message,price,now(),key,fingerprint).run();
   if(!r.meta.changes){const saved=await env.DB.prepare('SELECT id,fingerprint,delivery_date FROM video_orders WHERE submission_key=?').bind(key).first();return saved&&same(saved.fingerprint,fingerprint)?reply({id:saved.id,deliveryDate:saved.delivery_date},201):fail('Данные отправки изменились.',409);}
   ctx.waitUntil(emailOwner(env,'Новый заказ с датой получения Pakkasukko',[card.title,'Дата получения: '+delivery,name,email,phone,message,price,'Заявка: '+id].join('\n')));
   return reply({id,deliveryDate:delivery},201);
 }
 if(path==='/api/confirm-request'&&method==='POST'){
   const {token}=await parse(req);
   const parts=typeof token==='string'&&token.match(/^([a-f0-9-]{36})\.(\d{13})\.([a-f0-9]{64})$/);
   if(!parts)return fail('Ссылка недействительна.',400);
   const payload='booking-confirm/'+parts[1]+'.'+parts[2];
   const receiptKey=await bookingLinkKey(env.DB);
   if(!(receiptKey&&same(parts[3],await mac(receiptKey,payload)))&&!(env.SESSION_SECRET&&same(parts[3],await mac(env.SESSION_SECRET,payload))))return fail('Ссылка недействительна.',400);
   const [,id,deadline]=parts;
   if(Date.now()>=Number(deadline))return fail('Срок действия ссылки истёк. Свяжитесь с Дедом Морозом.',410);
   const row=await env.DB.prepare("SELECT expires,program FROM booking_receipt_mail WHERE booking_id=? AND stage='verify'").bind(id).first();
   if(row?.expires!==Number(deadline))return fail('Заявка не найдена.',404);
   const active="b.status IN ('pending','confirmed') AND d.final_status IS NULL AND NOT EXISTS(SELECT 1 FROM booking_trash t WHERE t.booking_id=b.id)";
   await env.DB.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) SELECT ?,'confirmed',?,? WHERE EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.id=? AND "+active+") ON CONFLICT DO NOTHING").bind(id,row.program,row.expires,id).run();
   const customer=await env.DB.prepare("SELECT b.email FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id JOIN booking_receipt_mail m ON m.booking_id=b.id AND m.stage='confirmed' WHERE b.id=? AND "+active).bind(id).first();
   if(!customer)return fail('Эта заявка больше не активна. Свяжитесь с Дедом Морозом.',409);
   const address=portalEmail(customer.email);
   if(address)ctx.waitUntil(beginPortalLogin(env,address,mac,sendEmail,{reuseActive:true}).catch(()=>console.warn('Pakkasukko could not email the customer sign-in link')));
   return reply({ok:true});
 }
 if(path==='/api/bookings'&&method==='POST'){
   const bookingOptions=await bookingState(env);
   if(!bookingOptions.enabled)return fail('Приём заявок пока не включён.',503);
   const site=await published(env),cards=site.cards||[];
   const input=await parse(req);
   if(deliveryConfig(site,input.service)?.mode==='delivery')return fail('Для этой услуги укажите дату получения в отдельной форме.',400);
   const key=input.submissionKey||'';
   if(key&&!/^[a-f0-9-]{36}$/.test(key))return fail('Неверный идентификатор отправки.');
   const fingerprint=key?await mac(env.SESSION_SECRET,JSON.stringify({...input,turnstileToken:''})):'';
   const replay=async()=>{
     const stored=key&&await env.DB.prepare('SELECT fingerprint,result FROM booking_submissions WHERE token=?').bind(key).first();
     if(!stored)return null;
     if(!same(stored.fingerprint,fingerprint))return fail('Данные отправки изменились.',409);
     const result=JSON.parse(stored.result);
     const ids=(result.receipts||[{id:result.id}]).map(v=>v.id).filter(Boolean);
     if(ids.length){
       const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE id IN ('+ids.map(()=>'?').join(',')+')').bind(...ids).first();
       if(count.n!==ids.length)return fail('Предыдущая заявка была удалена. Обновите календарь перед новым бронированием.',409);
     }
     return reply(result,201);
   };
   if(key){const previous=await replay();if(previous)return previous;}
   const visits=input.visits??[{slotId:input.slotId,address:input.address}];
   if(!Array.isArray(visits)||!visits.length||visits.length>25||visits.some(v=>!v||typeof v!=='object')||new Set(visits.map(v=>v.slotId)).size!==visits.length)return fail('Выберите от 1 до 25 разных интервалов.');
   let orders;
   try{orders=visits.map(v=>validateBooking({...input,slotId:v.slotId,address:v.address},cards.map(c=>c.id)));}
   catch(e){return fail(e.message);}
   const b=orders[0];
   const services=prices(site,await getContent(env)),fares=await fareSettings(env);
   b.city=approvedCity(fares,b.city)||b.city;
   const destinationPin=input.destinationPin;
   if(destinationPin&&(!validPin(destinationPin)||orders.length!==1))return fail('Точка на карте доступна для одного адреса в Финляндии.');
   const methodForBooking=bookingPaymentMode(fares.prepayments||defaultFare.prepayments);
   if((input.paymentMethod!==undefined||fares.prepayments?.paymentMethod!==undefined)&&input.paymentMethod!==methodForBooking)return reply({error:'Способ оплаты изменился. Проверьте условия и отправьте заявку снова.',fares,services},409);
   const serviceId=b.service;
   b.service=cards.find(c=>c.id===serviceId)?.title||serviceId;
   if(!await human(b.turnstileToken,req,env))return fail('Пройдите проверку от спама.',403);
   if(!await rateLimit(req,env,'booking',5,60))return fail('Слишком много запросов.',429);
   await expireBankHolds(env.DB);
   const placeholders=orders.map(()=>'?').join(',');
   const {results:slots}=await env.DB.prepare('SELECT * FROM slots WHERE NOT EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.slot_id=slots.id AND b.status IN(\'pending\',\'confirmed\') AND d.final_status IS NULL) AND id IN ('+placeholders+') ORDER BY start_at').bind(...orders.map(o=>o.slotId)).all();
   if(slots.length!==orders.length||slots.some(s=>s.status!=='open'||s.start_at<=fiNow()||s.start_at.slice(0,10)!==slots[0].start_at.slice(0,10)))return fail('Один из интервалов недоступен. Выберите свободное время в один день.',409);
   const cutoffs=await decemberReturnBy(env);
   if(slots.some(s=>!decemberSlotAllowed(s,b.city,cutoffs[s.start_at.slice(0,10)]??null)))return fail(decemberNotice+' Выберите другой город или время.',409);
   // Artist prices are read only from persisted tariffs, never from the browser.
   const programRates=performanceRows(fares,serviceId);
   const wantsPerformance=input.performanceMinutes!==undefined||input.performerCast!==undefined;
   const choice=wantsPerformance?performanceChoice(fares,serviceId,Number(input.performanceMinutes),input.performerCast):null;
   if((programRates.length&&!choice)||(!programRates.length&&wantsPerformance))return fail('Выберите доступную продолжительность и состав артистов. Обновите страницу.',409);
   if(choice&&slots.some(s=>(Date.parse(s.end_at+':00Z')-Date.parse(s.start_at+':00Z'))/60000<choice.minutes))
    return fail('Выбранного свободного интервала недостаточно для этой продолжительности. Выберите другое время.',409);
   // Recalculate with trusted slot timestamps. The client cannot choose its own holiday prices.
   const snapshot=quote(fares,services[serviceId],b.city,orders.length>1||(!input.visits&&input.group===true),slots.map(s=>s.start_at),choice);
   if(JSON.stringify(snapshot)!==input.quoteToken)return reply({error:'Тариф изменился. Проверьте новый расчёт и отправьте заявку ещё раз.',fares,services},409);
   const gift = input.giftCode ? await availableGiftCode(env.DB,input.giftCode,b.email) : null;
   const pricedVisit = index => discountVisit(visitQuote(snapshot,slots.length,index),gift);
   if(input.giftCode && (!gift || slots.length!==1 || !pricedVisit(0).discount || input.giftDiscount!==pricedVisit(0).discount))
    return fail('Код не применён. Проверьте код и итоговую цену для одного визита.',409);
   const auto=methodForBooking==='bank'&&fares.prepayments?.automaticBank===true;
   const planned=slots.map((_,i)=>prepaymentForVisit(fares,pricedVisit(i)));
   if(!(gift&&pricedVisit(0).total===0)&&methodForBooking==='stripe'&&!(String(env.STRIPE_SECRET_KEY||'').startsWith('sk_live_')&&String(env.STRIPE_WEBHOOK_SECRET||'').startsWith('whsec_')))return fail('Онлайн-оплата временно недоступна. Свяжитесь с администратором.',503);
   if(planned.some(Boolean)&&input.prepaymentTerms!=='accepted')return fail('Ознакомьтесь с условиями предоплаты и отмены перед отправкой заявки.');
   if((auto||input.paymentQuote!==undefined)&&JSON.stringify(planned)!==input.paymentQuote)return reply({error:'Предоплата изменилась. Проверьте сумму и отправьте заявку снова.',fares,services},409);
   const autoEligible=auto&&planned.some(Boolean)&&slots.every((_,i)=>Number.isInteger(pricedVisit(i).total));
   const seller=autoEligible?await bankProfile(env.DB):null;
   if(autoEligible&&(!seller||!env.SESSION_SECRET))return fail('Автоматический счёт временно недоступен. Свяжитесь с организатором.',503);
   const groupId=crypto.randomUUID(),statements=[],receipts=[];
   for(const [index,slot] of slots.entries()){
     const order=orders.find(o=>o.slotId===slot.id),id=crypto.randomUUID();
     const visit=pricedVisit(index);
     const payment=prepaymentForVisit(fares,visit);
     const saved={...visit,...(destinationPin?{destinationPin:{lat:destinationPin.lat,lng:destinationPin.lng}}:{}),...(payment?{prepayment:{...payment,termsVersion:'2026-11-26',acceptedAt:now()}}:{}),groupId};
     const holiday=saved.holidayName?' · '+saved.holidayName+' +'+saved.holidayPercent+'% ('+(saved.holidayExtra===null?'стоимость по согласованию':euros(saved.holidayExtra))+')':'';
     const artists=saved.durationMinutes?' · '+(saved.performerCast==='duo'?'Дед Мороз и Снегурочка':'Дед Мороз')+' · '+saved.durationMinutes+' минут':'';
     const detailCore=slots.length===1?describe(saved):'Визит '+(index+1)+'/'+slots.length+artists+holiday+' · Программа '+(saved.base==null?'по согласованию':euros(saved.base))+' · Доля дороги '+(saved.travel==null?'по согласованию':euros(saved.travel))+' · Итого '+(saved.total==null?'по согласованию':euros(saved.total));
     const detail=detailCore+(destinationPin?' · Место отмечено на карте: '+pinLink(destinationPin):'')+(saved.prepayment?' · Предоплата '+euros(saved.prepayment.amount):'');
     statements.push(env.DB.prepare("INSERT INTO bookings(id,slot_id,service,name,phone,email,city,address,message,status,created_at) VALUES(?,(SELECT id FROM slots WHERE id=? AND status='open' AND NOT EXISTS(SELECT 1 FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id WHERE b.slot_id=slots.id AND b.status IN('pending','confirmed') AND d.final_status IS NULL)),?,?,?,?,?,?,?,'pending',?)").bind(id,slot.id,b.service,b.name,b.phone,b.email,b.city,order.address,b.message,now()),
       env.DB.prepare("INSERT INTO booking_quotes(booking_id,snapshot,summary) VALUES(?,?,?)").bind(id,JSON.stringify(saved),detail),
       env.DB.prepare("INSERT INTO portal_original_times(booking_id,requested_start,requested_end) VALUES(?,?,?)").bind(id,slot.start_at,slot.end_at));
     if(gift)statements.push(env.DB.prepare('INSERT INTO gift_redemptions VALUES(?,?,?)').bind(gift.code,id,now()));
     let paymentUrl;
     if(autoEligible&&payment){const doc=autoAdvanceDocument({seller,order,serviceId,slot,quote:saved,hours:fares.prepayments.holdHours||24});const access=await createAdvanceAccess();doc.accessDigest=access.digest;statements.push(...advanceStatements(env.DB,id,doc,now()));paymentUrl='/api/advance/view?id='+id+'&token='+access.token;}
     receipts.push({id,time:slot.start_at,address:order.address,summary:detail,friendGiftPending:!(payment?.amount>0),...(paymentUrl?{paymentUrl}:{} )});
   }
   const result={id:receipts[0].id,receipts,status:'pending',summary:receipts.map(v=>v.summary).join(' / ')};
   statements.push(env.DB.prepare("INSERT INTO booking_receipt_mail(booking_id,stage,program,expires) VALUES(?,'verify',?,?)").bind(result.id,serviceCard(site,serviceId).title,0));
   if(key)statements.unshift(env.DB.prepare('INSERT INTO booking_submissions VALUES(?,?,?)').bind(key,fingerprint,JSON.stringify(result)));
   try{await env.DB.batch(statements);}catch(e){if(key){const previous=await replay();if(previous)return previous;}if(/gift_redemptions|gift code unavailable/.test(String(e)))return fail('Код уже использован или больше недействителен.',409);if(String(e).includes('NOT NULL'))return fail('Один из интервалов уже занят.',409);throw e;}
   if(bookingOptions.autoEmailVerification){
    ctx.waitUntil(dispatchReceipt(env,result.id,'verify','client',mac).catch(()=>{
     console.warn('Pakkasukko booking verification dispatch failed');
    }));
   }
   const paymentLinks=receipts.filter(v=>v.paymentUrl);
   if(paymentLinks.length&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email||''))ctx.waitUntil((async()=>{try{const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'pakkasukko-auto-'+groupId},body:JSON.stringify(await santaLetterEmail(env,url.origin,{from:env.FROM_EMAIL,to:[b.email],subject:'Pakkasukko · счёт предоплаты',text:'Время временно зарезервировано. Для оплаты откройте защищённые ссылки:\n'+paymentLinks.map(v=>v.time+' · '+url.origin+v.paymentUrl).join('\n')+'\nБронь подтверждается только после поступления оплаты.'}))});if(!response.ok)console.warn('Advance email not accepted',response.status);}catch(e){console.warn('Advance email failed',e.message);}})());
   ctx.waitUntil(emailOwner(env,'Новая заявка Pakkasukko',[b.service,b.name,b.phone,b.email,b.city,b.message,...receipts.map(v=>v.time+' · '+v.address+' · '+v.summary)].join('\n')));
   return reply(result,201);
 }
 if(path==='/api/messages'&&method==='POST'){
   if(!(await bookingState(env)).enabled)return fail('Сообщения пока не принимаются.',503);
   const b=await parse(req),name=clean(b.name,100),contact=clean(b.contact,150),body=clean(b.message,1800),token=clean(b.turnstileToken,2048),topic=clean(b.topic,100);
   const topics=['Вопрос о бронировании','Особенное поздравление','Корпоративный праздник','Сотрудничество','Персональные данные','Подарочный сертификат','Другое'];
   if(topic&&!topics.includes(topic))return fail('Выберите тему письма.');
   if(body.length<8)return fail('Напишите сообщение.');
   const message=topic?'Тема: '+topic+'\n\n'+body:body;
   if(name.length<2||contact.length<5||message.length<8)return fail('Укажите имя, контакт и сообщение.');
   if(!await human(token,req,env))return fail('Пройдите проверку от спама.',403);
   if(!await rateLimit(req,env,'message',5,60))return fail('Слишком много сообщений.',429);
   const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO messages(id,name,contact,message,status,created_at) VALUES(?,?,?,?,'unread',?)").bind(id,name,contact,message,now()).run();
   ctx.waitUntil(emailOwner(env,'Новое сообщение Pakkasukko','Имя: '+name+'\nКонтакт: '+contact+'\n\n'+message));
   return reply({ok:true,message:'Сообщение получено.'},201);
 }
 if(!path.startsWith('/api/admin/'))return fail('Маршрут не найден.',404);
 if(!env.DB)return fail('Независимая база Pakkasukko ещё не подключена.',503);
 if(path==='/api/admin/login'&&method==='POST'){
   if(!env.ADMIN_PASSWORD||!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return fail('Вход владельца ещё не настроен.',503);
   if(!await rateLimit(req,env,'login',8,30))return fail('Слишком много попыток входа.',429);
   const raw=await parse(req),candidate=clean(raw.password,500);
   if(!same(await mac(env.SESSION_SECRET,candidate),await mac(env.SESSION_SECRET,env.ADMIN_PASSWORD)))return fail('Неверный пароль.',401);
   const token=crypto.randomUUID()+crypto.randomUUID();
   const maxAge=raw.rememberMe==='1'?30*24*60*60:8*60*60;
   await env.DB.prepare('INSERT INTO sessions VALUES(?,?)').bind(await ownerSessionDigest(env,token),Date.now()+maxAge*1000).run();
   return reply({ok:true},200,{'Set-Cookie':'pakkasukko_session='+token+'; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(url.protocol==='https:'?'; Secure':'')});
 }
 if(path==='/api/admin/logout'&&method==='POST'){
   if(env.ADMIN_PASSWORD&&session(req))await env.DB.prepare('DELETE FROM sessions WHERE digest=?').bind(await ownerSessionDigest(env,session(req))).run();
   return reply({ok:true},200,{'Set-Cookie':'pakkasukko_session=; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=0'});
 }
 if(!await adminOK(req,env))return fail('Необходим вход владельца.',401);
 if(path==='/api/admin/bookings/cash-receipt'||path==='/api/admin/bookings/cash-receipt/pdf')return ownerCashReceipt(req,env,url,{parse,reply,fail});
 if(path==='/api/admin/bookings/customer-price')return ownerBookingPrice(req,url,env.DB,{parse,reply,fail});
 if(path==='/api/admin/bookings/trip-group')return ownerTripGroup(req,url,env.DB,{parse,reply,fail});
 if(path==='/api/admin/bookings/customer-notes')return ownerPortalNotes(req,env.DB,url,{parse,reply,fail,env,send:sendEmail});
 if(path==='/api/admin/bookings/portal-invite'&&method==='POST')return inviteToPortal(req,env,{parse,reply,fail,send:sendEmail,limit:rateLimit});
 if(path==='/api/admin/request-email-sample'&&method==='POST'){
   const {stage,key,theme='light'}=await parse(req);
   if(!['light','dark'].includes(theme))return fail('Выберите оформление письма.',400);
   if(!['verify','confirmed'].includes(stage)||typeof key!=='string'||!/^[a-f0-9-]{36}$/.test(key))return fail('Проверьте выбранное письмо.',400);
   if(!env.RESEND_API_KEY||!env.FROM_EMAIL||!env.OWNER_EMAIL)return fail('Проверьте настройки почты администратора.',503);
   const message=requestEmail(stage,'Сказка для всей семьи',siteUrl+'/confirm-request.html#preview',theme);
   const sent=await fetch('https://api.resend.com/emails',{method:'POST',
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'admin-sample/'+stage+'/'+theme+'/'+key},
    body:JSON.stringify({from:env.FROM_EMAIL,to:[env.OWNER_EMAIL],...message})});
   return sent.ok?reply({ok:true}):fail('Не удалось подтвердить отправку. Повторите попытку.',502);
 }
 if(path==='/api/admin/bookings/send-receipt'&&method==='POST'){
   const {id,stage,recipient}=await parse(req);
   if(!['verify','confirmed'].includes(stage))return fail('Неизвестный вид письма.');
   if(!['owner','client'].includes(recipient))return fail('Выберите получателя.');
   const status=await dispatchReceipt(env,clean(id,80),stage,recipient,mac);
   if(status==='failed')return fail('Сервис почты не подтвердил отправку. Обновите карточку и повторите безопасно.',502);
   if(status==='blocked')return fail('Отправка недоступна. Обновите карточку заявки.',409);
   return reply({ok:true});
 }
 if(path==='/api/admin/reviews')return reviewsAdmin(method,env.DB,method==='POST'?await parse(req):null,reply,fail);
 if(path.startsWith('/api/admin/finance/'))return ownerFinance(req,env.DB,url,{reply,fail});
 if(path.startsWith('/api/admin/billing/'))return billing(req,env,path.split('/').pop(),reply);
  if(path.startsWith('/api/admin/prepayments/'))return prepaymentsAPI(req,env,path.split('/').pop(),reply);
  if(path.startsWith('/api/admin/stripe/'))return stripeAdmin(req,env,path.split('/').pop(),reply);
 if(path.startsWith('/api/admin/music/'))return musicAPI(req,env,path,reply,true);
 if(path.startsWith('/api/admin/media/'))return mediaAPI(req,env,path,reply,true);
 if(path==='/api/admin/editor/intro-copy-2026'&&method==='POST')return reply(await applyIntroCopy(env.DB));
 if(path==='/api/admin/tariffs/doorstep-2026'&&method==='POST')return reply(await applyDoorstepTariffs(env.DB));
 if(path==='/api/admin/tariffs/competitive-2026'&&method==='POST')return reply(await applyCompetitiveTariffs(env.DB));
 if(path==='/api/admin/interview'){
  if(method==='GET')return reply({enabled:await interviewVisible(env),text:await interviewCopy(env),videoUrl:await interviewVideo(env)});
  if(method!=='POST')return fail('Метод не поддерживается.',405);
  if(req.headers.get('Origin')!==url.origin)return fail('Откройте настройки администратора на сайте.',403);
  const body=await parse(req);
  if(typeof body?.enabled!=='boolean')return fail('Укажите, показывать ли интервью.');
  const text=body.text===undefined?await interviewCopy(env):validateInterviewText(body.text);
  if(!text)return fail('Заполните текст интервью и проверьте длину полей.');
  const id=body.videoUrl===undefined?null:parseInterviewVideo(body.videoUrl);
  if(body.videoUrl!==undefined&&!id)return fail('Укажите ссылку на конкретное видео YouTube.');
  if(body.text===undefined&&!id)await setSetting(env,'homepage_interview',body.enabled?'1':'0');
  else await env.DB.batch([
   settingWrite(env,'homepage_interview',body.enabled?'1':'0'),
   ...(body.text===undefined?[]:[settingWrite(env,'homepage_interview_text',JSON.stringify(text))]),
   ...(id?[settingWrite(env,'homepage_interview_video',id)]:[])
  ]);
  return reply({enabled:body.enabled,text,videoUrl:id?interviewVideoUrl(id):await interviewVideo(env)});
 }
 if(path==='/api/admin/gift-workshop'){
  if(method==='GET')return reply(await giftWorkshopSettings(env));
  const body=await parse(req);
  const title=clean(body?.title,100),description=clean(body?.description,400),button=clean(body?.button,45);
  if(typeof body?.enabled!=='boolean'||!title||!description||!button)return fail('Заполните заголовок, описание и текст кнопки.');
  const workshop={enabled:body.enabled,title,description,button};
  await setSetting(env,'gift_workshop',JSON.stringify(workshop));
  return reply(workshop);
 }
 if(path==='/api/admin/gift-codes')return giftAdmin(req,env.DB,reply);
 if(path==='/api/admin/bookings/issue-bonus'&&method==='POST'){
  const body=await parse(req);
  if(body?.activateForFriend!==true||typeof body.id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.id))return fail('Подтвердите активацию подарочного кода для друзей.');
  const result=await issueBookingBonus(env.DB,body.id);
  return result?reply({bonus:result}):fail('Код можно активировать для подтверждённого заказа с email клиента.',409);
 }
 if(path==='/api/admin/distance-settings'&&method==='GET')return reply(await distanceSettings(env));
 if(path==='/api/admin/distance-settings'&&method==='POST')return await saveDistanceSettings(env,await parse(req))?reply({ok:true}):fail('Проверьте настройки и наличие ключей Google Maps и Routes.');
 if(path==='/api/admin/public-cities'&&['GET','POST'].includes(method)){
  const cities=routeCities(await fareSettings(env))||[];
  if(method==='GET')return reply({cities,published:await selectedPublicCities(env)});
  const selected=(await parse(req))?.cities;
  if(!Array.isArray(selected)||selected.length>cities.length||new Set(selected).size!==selected.length||selected.some(city=>typeof city!=='string'||!cities.includes(city)))return fail('Список городов изменился. Откройте настройки заново.');
  await setSetting(env,'public_route_cities',JSON.stringify(cities.filter(city=>selected.includes(city))));
  return reply({ok:true});
 }
 if(path==='/api/admin/travel-fare'&&method==='POST'){
   const f=await parse(req);
   if(!validFare(f))return fail('Проверьте цену топлива, расход, километраж и режим оплаты.');
   if(f.prepayments?.paymentMethod==='stripe'&&!(String(env.STRIPE_SECRET_KEY||'').startsWith('sk_live_')&&String(env.STRIPE_WEBHOOK_SECRET||'').startsWith('whsec_')))return fail('Для онлайн-оплаты необходимо подключить Stripe в рабочем режиме.',409);
   if(f.prepayments?.paymentMethod==='bank'&&f.prepayments.automaticBank&&(!env.SESSION_SECRET||!await bankProfile(env.DB)))return fail('Для автоматического счёта заполните и проверьте финский IBAN, BIC / SWIFT, имя получателя и налоговые реквизиты.',409);
   const km=f.km,routes=f.routes;
   await setSetting(env,'travel_fare',JSON.stringify({fuel:f.fuel,consumption:f.consumption,km,routes,holidayPercent:f.holidayPercent??50,...(f.holidayRules!==undefined?{holidayRules:f.holidayRules}:{}),holidaySort:f.holidaySort||'date',...(f.performance!==undefined?{performance:f.performance}:{}),...(f.prepayments!==undefined?{prepayments:f.prepayments}:{})}));
   return reply({ok:true});
 }
 if(path==='/api/admin/santa-letter/send'&&method==='POST'){
   const input=await parse(req);
   const email=clean(input.email,150),subject=clean(input.subject,150),message=String(input.message||'').trim();
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!subject||!message||message.length>3000)return fail('Укажите email, тему и текст письма (до 3000 символов).');
   const fromAddress=(String(env.FROM_EMAIL||'').match(/<([^<>]+)>\s*$/)?.[1]||String(env.FROM_EMAIL||'')).trim().toLowerCase();
   if(fromAddress.endsWith('@resend.dev')&&email.toLowerCase()!==String(env.OWNER_EMAIL||'').trim().toLowerCase()){
    return fail('Письмо не отправлено. Сейчас подключён тестовый отправитель Resend: он доступен только для проверки. Для отправки клиентам настройте адрес отправителя на подтверждённом домене.',409);
   }
   try{
    await sendEmail(env,email,subject,message,url.origin,{required:true});
    try{await saveSent(env.DB,{to:email,subject,message,from:env.FROM_EMAIL});}
    catch{console.warn('Pakkasukko sent letter history write failed');return reply({ok:true,saved:false});}
    return reply({ok:true,saved:true});
   }catch(e){return fail(e.message,502);}
 }
 if(path==='/api/admin/editor')return await editorAPI(req,env,path,reply);
 if(path==='/api/admin/video-orders'&&method==='GET'){
   const r=await env.DB.prepare('SELECT v.id,v.service,v.delivery_date,v.name,v.email,v.phone,v.message,v.price_label,v.status,v.notes,v.created_at,EXISTS(SELECT 1 FROM finance_test_order_exclusions fx WHERE fx.order_id=v.id) AS is_test,(SELECT trashed_at FROM video_order_trash tr WHERE tr.order_id=v.id) AS trashed_at FROM video_orders v ORDER BY delivery_date,created_at LIMIT 1000').all();return reply({orders:r.results||[]});
 }
 if(path==='/api/admin/video-orders/update'&&method==='POST'){
   const b=await parse(req),id=clean(b.id,80),status=clean(b.status,15),date=clean(b.deliveryDate,10);
   const old=await env.DB.prepare('SELECT status,delivery_date,email FROM video_orders WHERE id=? AND NOT EXISTS(SELECT 1 FROM video_order_trash WHERE order_id=video_orders.id)').bind(id).first();
   if(!old)return fail('Заказ не найден.',404);
   const transitions={pending:['pending','confirmed','declined','cancelled'],confirmed:['confirmed','completed','cancelled'],completed:['completed'],declined:['declined'],cancelled:['cancelled']};
   if(!transitions[old.status]?.includes(status)||!validStamp(date+'T00:00'))return fail('Проверьте дату и статус.',409);
   if(date!==old.delivery_date&&(!['pending','confirmed'].includes(old.status)||date<fiNow().slice(0,10)))return fail('Нельзя перенести завершённый заказ или выбрать прошедшую дату.',409);
   const r=await env.DB.prepare('UPDATE video_orders SET status=?,delivery_date=?,notes=? WHERE id=? AND status=? AND delivery_date=?').bind(status,date,clean(b.notes,1500),id,old.status,old.delivery_date).run();
   if(!r.meta.changes)return fail('Заказ изменился. Обновите страницу.',409);
   if(old.status!=='pending'||status!=='confirmed')return reply({ok:true});
   const deliveryDate=date.split('-').reverse().join('.');
   try{
    await sendEmail(env,old.email,'Pakkasukko · Ваш заказ в работе',[
     'Здравствуйте!',
     'Ваш заказ Pakkasukko принят в работу.',
     'Согласованная дата получения: '+deliveryDate+'.',
     'Номер заказа: '+id
    ].join('\n\n'),url.origin);
    return reply({ok:true,notification:'sent'});
   }catch(e){
    console.warn('Pakkasukko video order email failed:',e?.message);
    return reply({ok:true,notification:'failed'});
   }
 }
 if(path.startsWith('/api/admin/video-orders/')&&method==='POST'&&['delete','untrash','restore','purge'].includes(path.split('/').pop())){
   const {id:input}=await parse(req),id=clean(input,80),action=path.split('/').pop();
   if(action==='purge'&&await env.DB.prepare('SELECT 1 FROM finance_video_invoice_links WHERE video_order_id=?').bind(id).first())
    return fail('Заказ связан со счётом. Документы нужно сохранить.',409);
   const commands={
    delete:["INSERT INTO video_order_trash(order_id,trashed_at) SELECT id,? FROM video_orders WHERE id=? AND status IN('cancelled','declined') ON CONFLICT DO NOTHING",[now(),id]],
    untrash:['DELETE FROM video_order_trash WHERE order_id=?',[id]],
    restore:["UPDATE video_orders SET status=CASE WHEN status='completed' THEN 'confirmed' ELSE 'pending' END WHERE id=? AND status IN('cancelled','declined','completed') AND NOT EXISTS(SELECT 1 FROM video_order_trash WHERE order_id=video_orders.id)",[id]],
    purge:["DELETE FROM video_orders WHERE id=? AND status IN('cancelled','declined') AND EXISTS(SELECT 1 FROM video_order_trash WHERE order_id=video_orders.id) AND NOT EXISTS(SELECT 1 FROM finance_video_invoice_links WHERE video_order_id=video_orders.id)",[id]]
   };
   const [sql,args]=commands[action];
   const r=await env.DB.prepare(sql).bind(...args).run();
   return r.meta.changes?reply({ok:true}):fail('Заказ не найден или это действие недоступно для его статуса.',409);
 }
 if(path==='/api/admin/booking-state'&&method==='GET')return reply(await bookingState(env));
 if(path==='/api/admin/booking-email-settings'&&method==='POST'){
  const body=await parse(req);
  if(typeof body?.autoEmailVerification!=='boolean')return fail('Укажите, отправлять ли письма автоматически.');
  await setSetting(env,'auto_booking_email_verification',String(body.autoEmailVerification));
  return reply({ok:true,autoEmailVerification:body.autoEmailVerification});
 }
 if(path==='/api/admin/email-test'&&method==='POST'){
   if(!env.RESEND_API_KEY||!env.FROM_EMAIL||!env.OWNER_EMAIL)return fail('Сначала настройте почтовые параметры Resend.',409);
   try{
     await sendOwnerEmail(env,'Pakkasukko: проверка уведомлений','Это тестовое письмо из календаря Pakkasukko. Если вы получили его, подтвердите получение в админке перед запуском приёма заявок.');
     await setSetting(env,'mail_test',now());
     await setSetting(env,'mail_received','false');
     return reply({ok:true,message:'Почтовый сервис принял тестовое письмо. Проверьте входящие и папку спама.'});
   }catch(e){return fail(e?.message||'Не удалось отправить тестовое письмо.',502);}
 }
 if(path==='/api/admin/booking-state'&&method==='POST'){
   const body=await parse(req);
   if(typeof body.enabled!=='boolean')return fail('Укажите, включать ли приём заявок.');
   if(!body.enabled){
     await setSetting(env,'enabled','false');
     return reply(await bookingState(env));
   }
   if(body.mailReceived!==true||body.privacyConfirmed!==true)return fail('Подтвердите получение письма и публикацию политики конфиденциальности.',409);
   await setSetting(env,'mail_received','true');
   await setSetting(env,'privacy_confirmed','true');
   const state=await bookingState(env);
   if(!state.canEnable)return reply({error:'Не все условия выполнены.',missing:state.missing},409);
   await setSetting(env,'enabled','true');
   return reply(await bookingState(env));
 }
 if(path==='/api/admin/live-stamp'&&method==='GET'){
   const versions=await env.DB.prepare('SELECT category,version FROM admin_live_revisions').all();
   return reply({versions:Object.fromEntries((versions.results||[]).map(row=>[row.category,row.version])),unreadMessages:await unreadCount(env.DB)});
 }
 if(path==='/api/admin/dashboard'&&method==='GET'){
   await expireBankHolds(env.DB);
   const [slots,bookings,unreadMessages]=await Promise.all([env.DB.prepare('SELECT * FROM slots ORDER BY start_at LIMIT 1000').all(),env.DB.prepare('SELECT b.*,EXISTS(SELECT 1 FROM finance_test_order_exclusions fx WHERE fx.order_id=b.id) AS is_test,(SELECT trashed_at FROM booking_trash tr WHERE tr.booking_id=b.id) AS trashed_at,EXISTS(SELECT 1 FROM portal_verified_bookings pv WHERE pv.booking_id=b.id AND pv.email=lower(trim(b.email))) AS portal_email_verified,(SELECT COUNT(*) FROM portal_order_notes pn WHERE pn.booking_id=b.id AND pn.author=\'client\') AS customer_note_count,(SELECT COUNT(*) FROM portal_wish_proposals wp WHERE wp.booking_id=b.id AND wp.status=\'pending\') AS customer_pending_wish_count,bonus.code AS bonus_code,bonus_gift.expires AS bonus_expires,bonus_gift.state AS bonus_state,bonus_used.booking_id IS NOT NULL AS bonus_used,referral_bonus.code AS referral_code,referral_source.id AS referral_booking_id,referral_source.name AS referral_name,referral_source.city AS referral_city,referral_source.address AS referral_address,COALESCE(referral_original.requested_start,(SELECT old_start FROM booking_moves WHERE booking_id=referral_source.id ORDER BY created_at,id LIMIT 1),referral_slot.start_at) AS referral_requested_start,'+receiptStatusSql()+' AS receipt_mail,'+receiptStatusSql(true)+' AS receipt_preview,mail.stage AS receipt_stage,q.summary AS quote_summary,q.snapshot AS quote_snapshot,t.share,t.participants,i.number AS invoice_number,i.sent_at,p.number AS deposit_number,p.amount AS deposit_amount,p.refunded_amount AS deposit_refunded,p.status AS deposit_status,p.sent_at AS deposit_sent,p.due_date AS deposit_due,p.bank_note AS deposit_note,(SELECT COUNT(*) FROM stripe_checkouts c WHERE c.booking_id=b.id AND c.status=\'paid\') AS stripe_paid,s.start_at,s.end_at,d.price,d.notes,d.final_status,g.guest_count,g.guest_names,g.program_notes FROM bookings b LEFT JOIN booking_bonuses bonus ON bonus.source_booking_id=b.id LEFT JOIN gift_codes bonus_gift ON bonus_gift.code=bonus.code LEFT JOIN gift_redemptions bonus_used ON bonus_used.code=bonus.code LEFT JOIN gift_redemptions referral_used ON referral_used.booking_id=b.id LEFT JOIN booking_bonuses referral_bonus ON referral_bonus.code=referral_used.code LEFT JOIN bookings referral_source ON referral_source.id=referral_bonus.source_booking_id LEFT JOIN slots referral_slot ON referral_slot.id=referral_source.slot_id LEFT JOIN portal_original_times referral_original ON referral_original.booking_id=referral_source.id LEFT JOIN booking_receipt_mail mail ON mail.booking_id=b.id AND mail.stage=(SELECT m.stage FROM booking_receipt_mail m WHERE m.booking_id=b.id ORDER BY m.stage=\'confirmed\' DESC LIMIT 1) JOIN slots s ON s.id=b.slot_id LEFT JOIN booking_details d ON d.booking_id=b.id LEFT JOIN booking_program g ON g.booking_id=b.id LEFT JOIN booking_quotes q ON q.booking_id=b.id LEFT JOIN trip_shares t ON t.booking_id=b.id LEFT JOIN invoices i ON i.booking_id=b.id LEFT JOIN prepayment_requests p ON p.booking_id=b.id ORDER BY s.start_at,b.created_at LIMIT 1000').all(),unreadCount(env.DB)]);
   return reply({fares:await fareSettings(env),slots:slots.results||[],bookings:bookings.results||[],unreadMessages,content:await getContent(env)});
 }
 if(path==='/api/admin/content'&&method==='POST'){const value=normalizeContent(await parse(req));await env.DB.prepare("INSERT INTO content(key,value) VALUES('site',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(value)).run();return reply({ok:true,content:value});}
 if(path==='/api/admin/slots/travel-cutoffs'&&method==='GET')return reply({cutoffs:await decemberReturnBy(env)});
 if(path==='/api/admin/slots/travel-cutoffs'&&method==='POST'){
   const body=await parse(req);
   if(typeof body.date!=='string'||!/^2026-12-\d{2}$/.test(body.date)||!earlyDecember(body.date)||!validReturnBy(body.returnBy))return fail('Проверьте дату и время возвращения.');
   const cutoffs=await decemberReturnBy(env);cutoffs[body.date]=body.returnBy;
   await setSetting(env,'december_return_by',JSON.stringify(cutoffs));
   return reply({ok:true,cutoffs});
 }
 if(path==='/api/admin/slots/december-2026'&&method==='POST')return reply(await applyDecember2026(env.DB,fiNow(),now()));
 if(path==='/api/admin/slots'&&method==='POST'){
   const b=await parse(req),start=clean(b.startAt,16),minutes=Number(b.minutes),status=b.status==='blocked'?'blocked':'open';
   if(!validStamp(start)||!Number.isInteger(minutes)||minutes<15||minutes>480||start<=fiNow())return fail('Проверьте дату и длительность.');
   const end=addMinutes(start,minutes);
   const overlap=await env.DB.prepare('SELECT id FROM slots WHERE start_at<? AND end_at>? LIMIT 1').bind(end,start).first();
   if(overlap)return fail('Время пересекается с существующим интервалом.',409);
   const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO slots(id,start_at,end_at,status,note,created_at) VALUES(?,?,?,?,?,?)').bind(id,start,end,status,clean(b.note,180),now()).run();
   return reply({ok:true,id},201);
 }
 if((path==='/api/admin/bookings/move'||path==='/api/admin/slots/edit')&&method==='POST')return reschedule(req,env,reply,fiNow,now,async(row,start,end)=>{
   if(!env.RESEND_API_KEY||!env.FROM_EMAIL)throw Error('Mail unavailable');
   const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(await santaLetterEmail(env,url.origin,{from:env.FROM_EMAIL,to:[row.email],subject:'Pakkasukko · Изменение времени визита',text:'Здравствуйте! Новое согласованное время визита: '+start.replace('T',' ')+' – '+end.replace('T',' ')+', по времени Финляндии. Прежнее время: '+row.start_at.replace('T',' ')+'. Номер заявки: '+row.id}))});if(!r.ok)throw Error('Mail not accepted');
 });
 if(path==='/api/admin/bookings/move-history'&&method==='GET'){const id=clean(url.searchParams.get('id'),80);const r=await env.DB.prepare('SELECT old_start,old_end,new_start,new_end,created_at FROM booking_moves WHERE booking_id=? ORDER BY created_at DESC').bind(id).all();return reply({moves:r.results});}
 if(path==='/api/admin/slots/delete'&&method==='POST'){
   const b=await parse(req);const r=await env.DB.prepare("DELETE FROM slots WHERE id=? AND status!='reserved' AND NOT EXISTS(SELECT 1 FROM bookings WHERE slot_id=slots.id)").bind(clean(b.id,80)).run();
   return r.meta.changes?reply({ok:true}):fail('Нельзя удалить занятый интервал или время с заявками.',409);
 }
 if(path==='/api/admin/bookings/status'&&method==='POST'){
   const b=await parse(req),id=clean(b.id,80),status=clean(b.status,15);
   if(status==='declined'){
     const auto=await env.DB.prepare("SELECT 1 FROM prepayment_requests WHERE booking_id=? AND json_extract(document,'$.automatic')=1").bind(id).first();
     if(auto)return fail('Для финансового резерва используйте «Отменить», чтобы освободить время и сохранить счёт.',409);
   }
   if(['confirmed','declined'].includes(status)){
     if(status==='confirmed'){
       const q=await env.DB.prepare('SELECT snapshot FROM booking_quotes WHERE booking_id=?').bind(id).first();
       if(q&&JSON.parse(q.snapshot).prepayment?.amount>0)return fail('Для этой заявки сначала выставьте авансовый счёт и проверьте оплату.',409);
     }
     try{
       const changed=status==='confirmed'
        ?await confirmBookingWithBonus(env.DB,id)
        :(await env.DB.prepare("UPDATE bookings SET status='declined' WHERE id=? AND status='pending' AND NOT EXISTS(SELECT 1 FROM booking_details WHERE booking_id=? AND final_status IS NOT NULL)").bind(id,id).run()).meta.changes===1;
       return changed?reply({ok:true}):fail('Статус уже изменён.',409);
     }catch(error){
       if(String(error?.message||error).includes('slot unavailable'))return fail('Этот интервал уже занят.',409);
       console.error('Pakkasukko booking status transaction rolled back');
       return fail('Статус не сохранён. Обновите заявку и попробуйте ещё раз.',503);
     }
   }
   if(!['completed','cancelled'].includes(status))return fail('Недопустимый статус.');
   const r=await env.DB.prepare("INSERT INTO booking_details(booking_id,final_status) SELECT id,? FROM bookings WHERE id=? AND (status='confirmed' OR (status='pending' AND ?='cancelled')) ON CONFLICT(booking_id) DO UPDATE SET final_status=excluded.final_status WHERE booking_details.final_status IS NULL").bind(status,id,status).run();
   return r.meta.changes?reply({ok:true}):fail('Переход недоступен.',409);
 }
 if(path==='/api/admin/bookings/delete'&&method==='POST'){
   const {id:input}=await parse(req),id=clean(input,80);
   if(!id)return fail('Выберите заказ.');
   const result=await env.DB.prepare(`INSERT INTO booking_trash(booking_id,trashed_at)
    SELECT b.id,? FROM bookings b LEFT JOIN booking_details d ON d.booking_id=b.id
    WHERE b.id=? AND (b.status='declined' OR d.final_status='cancelled')
    AND NOT EXISTS(SELECT 1 FROM invoices WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM prepayment_requests WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM stripe_checkouts WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM cash_receipts WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM trip_shares WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM booking_bonuses WHERE source_booking_id=b.id)
    ON CONFLICT DO NOTHING`).bind(now(),id).run();
   return result.meta.changes?reply({ok:true}):fail('Можно переместить только отменённый или отклонённый заказ без финансовых документов, поездки и выданного промокода.',409);
 }
 if(path==='/api/admin/bookings/untrash'&&method==='POST'){
   const {id:input}=await parse(req),id=clean(input,80);
   const result=await env.DB.prepare('DELETE FROM booking_trash WHERE booking_id=?').bind(id).run();
   return result.meta.changes?reply({ok:true}):fail('Заказа уже нет в корзине.',409);
 }
 if(path==='/api/admin/bookings/restore'&&method==='POST'){
   const {id:input}=await parse(req),id=clean(input,80);
   if(!id)return fail('Выберите заказ.');
   const available=`s.id=b.slot_id AND ((s.status='open' AND s.booking_id IS NULL) OR (s.status='reserved' AND s.booking_id=b.id))
    AND NOT EXISTS(SELECT 1 FROM bookings other LEFT JOIN booking_details od ON od.booking_id=other.id
     WHERE other.slot_id=b.slot_id AND other.id<>b.id AND other.status IN('pending','confirmed') AND od.final_status IS NULL)
    AND NOT EXISTS(SELECT 1 FROM booking_trash WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM invoices WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM prepayment_requests WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM stripe_checkouts WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM cash_receipts WHERE booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM trip_shares WHERE booking_id=b.id)`;
   const outcomes=await env.DB.batch([
    env.DB.prepare(`UPDATE booking_details SET final_status=NULL
     WHERE booking_id=? AND final_status IN('completed','cancelled') AND EXISTS(
      SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.id=booking_details.booking_id
      AND b.status IN('pending','confirmed') AND `+available+`
      AND (booking_details.final_status='completed' OR NOT EXISTS(
       SELECT 1 FROM booking_quotes q WHERE q.booking_id=b.id AND COALESCE(json_extract(q.snapshot,'$.discount'),0)>0
       AND NOT EXISTS(SELECT 1 FROM gift_redemptions WHERE booking_id=b.id))))`).bind(id),
    env.DB.prepare(`UPDATE bookings SET status='pending' WHERE id=? AND status='declined'
      AND NOT EXISTS(SELECT 1 FROM booking_details WHERE booking_id=bookings.id AND final_status IS NOT NULL)
      AND EXISTS(SELECT 1 FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.id=bookings.id AND `+available+`
       AND NOT EXISTS(SELECT 1 FROM booking_quotes q WHERE q.booking_id=b.id AND COALESCE(json_extract(q.snapshot,'$.discount'),0)>0
        AND NOT EXISTS(SELECT 1 FROM gift_redemptions WHERE booking_id=b.id)))`).bind(id)
   ]);
   return outcomes.some(x=>x.meta.changes)?reply({ok:true}):fail('Заказ не возвращён. Проверьте: время свободно, заказ не в корзине, нет финансовых документов и скидка не была освобождена.',409);
 }
 if(path==='/api/admin/bookings/purge'&&method==='POST'){
   const body=await parse(req),id=clean(body?.id,80);
   if(!id)return fail('Выберите заказ.');
   try{
     if(await env.DB.prepare(`SELECT 1 WHERE EXISTS(SELECT 1 FROM invoices WHERE booking_id=?)
      OR EXISTS(SELECT 1 FROM prepayment_requests WHERE booking_id=?) OR EXISTS(SELECT 1 FROM stripe_checkouts WHERE booking_id=?)
      OR EXISTS(SELECT 1 FROM cash_receipts WHERE booking_id=?) OR EXISTS(SELECT 1 FROM trip_shares WHERE booking_id=?)`).bind(id,id,id,id,id).first())
      return fail('Удаление запрещено: по заказу сохранены финансовые документы или поездка.',409);
     if(await env.DB.prepare('SELECT 1 FROM booking_bonuses WHERE source_booking_id=?').bind(id).first())
      return fail('Заказ связан с подарочным промокодом. Оставьте его в архиве, чтобы сохранить историю рекомендаций.',409);
     const r=await env.DB.prepare('DELETE FROM bookings WHERE id=? AND EXISTS(SELECT 1 FROM booking_trash WHERE booking_id=bookings.id)').bind(id).run();
     return r.meta.changes?reply({ok:true}):fail('Заказ уже удалён или не найден.',404);
   }catch(e){
     const msg=String(e?.message||e);
     if(msg.includes('booking active'))return fail('Сначала отмените или отклоните заказ. Выполненные заказы не удаляются.',409);
     if(msg.includes('booking financial lock'))return fail('Удаление запрещено: по заказу выписан счёт или зафиксирована поездка.',409);
     console.warn('Booking deletion rejected',msg);return fail('Не удалось удалить заказ. Данные сохранены.',409);
   }
 }
 if(path==='/api/admin/bookings/program'&&method==='POST'){
   const body=await parse(req),id=clean(body?.id,80);
   const count=body?.guestCount;
   if(!id||!(count===null||Number.isInteger(count)&&count>=1&&count<=10000)||typeof body.guestNames!=='string'||typeof body.programNotes!=='string'||body.guestNames.length>4000||body.programNotes.length>4000)return fail('Проверьте количество гостей и длину записей.');
   const result=await env.DB.prepare("INSERT INTO booking_program(booking_id,guest_count,guest_names,program_notes) SELECT id,?,?,? FROM bookings WHERE id=? ON CONFLICT(booking_id) DO UPDATE SET guest_count=excluded.guest_count,guest_names=excluded.guest_names,program_notes=excluded.program_notes").bind(count,clean(body.guestNames,4000),clean(body.programNotes,4000),id).run();
   return result.meta.changes?reply({ok:true}):fail('Заявка не найдена.',404);
 }
 if(path==='/api/admin/bookings/details'&&method==='POST'){
   const b=await parse(req),minutes=Number(b.minutes);
   if(!Number.isInteger(minutes)||minutes<15||minutes>480)return fail('Проверьте длительность.');
   const row=await env.DB.prepare('SELECT s.*,q.snapshot FROM slots s JOIN bookings b ON b.slot_id=s.id LEFT JOIN booking_quotes q ON q.booking_id=b.id WHERE b.id=?').bind(b.id).first();
   if(!row)return fail('Заявка не найдена.',404);
   const financial=await env.DB.prepare('SELECT 1 FROM prepayment_requests WHERE booking_id=?').bind(b.id).first();
   if((financial||row.booking_id&&row.booking_id!==b.id)&&addMinutes(row.start_at,minutes)!==row.end_at)return fail('Нельзя менять продолжительность зарезервированного или оплаченного интервала.',409);
   const bookedMinutes=row.snapshot?JSON.parse(row.snapshot).durationMinutes:0;
   if(bookedMinutes&&minutes<bookedMinutes)return fail('Интервал нельзя сделать короче подтверждённой продолжительности выступления.',409);
   try{await env.DB.batch([
    env.DB.prepare('UPDATE slots SET end_at=? WHERE id=?').bind(addMinutes(row.start_at,minutes),row.id),
    env.DB.prepare('INSERT INTO booking_details(booking_id,price,notes) VALUES(?,?,?) ON CONFLICT(booking_id) DO UPDATE SET price=excluded.price,notes=excluded.notes').bind(b.id,clean(b.price,80),clean(b.notes,1500))
   ]);}catch{return fail('Длительность пересекается с другим интервалом.',409);}
   return reply({ok:true});
 }
 if(path==='/api/admin/messages/list'&&method==='GET'){
  return reply(await listMailbox(env.DB,url.searchParams.get('folder'),url.searchParams.get('page')));
 }
 if(path==='/api/admin/messages/open'&&method==='POST'){
  const b=await parse(req);
  const message=await mailDetail(env.DB,b?.id,{markRead:true});
  return message?reply({message,unread:await unreadCount(env.DB)}):fail('Письмо не найдено.',404);
 }
 if(path==='/api/admin/messages/all-read'&&method==='POST'){
  await markAllRead(env.DB);return reply({ok:true});
 }
 if(path==='/api/admin/messages/action'&&method==='POST'){
  const b=await parse(req);
  return await mailAction(env.DB,b?.id,b?.action)?reply({ok:true}):fail('Действие недоступно для этого письма.',409);
 }
 if(path==='/api/admin/messages/files'&&method==='GET'){
  return mailFiles(env,url.searchParams.get('id'),url.searchParams.get('attachment'),reply,fail);
 }
 // Older admin tabs can still mark mail read, but cannot permanently delete it.
 if(['/api/admin/messages/delete','/api/admin/messages/read'].includes(path)&&method==='POST'){
  const b=await parse(req);
  return await mailAction(env.DB,b?.id,path.endsWith('/delete')?'trash':'read')?reply({ok:true}):fail('Действие недоступно для этого письма.',409);
 }
 if(path==='/api/admin/schedule.csv'&&method==='GET'){const r=await env.DB.prepare('SELECT start_at,end_at,status,note FROM slots ORDER BY start_at').all();return csv(r.results,['start_at','end_at','status','note'],'pakkasukko-schedule.csv');}
 if(path==='/api/admin/export'&&method==='GET'){const keys=['start_at','end_at','service','name','phone','email','city','address','message','price','quote_summary','notes','guest_count','guest_names','program_notes','status','created_at'];const r=await env.DB.prepare('SELECT s.start_at,s.end_at,b.service,b.name,b.phone,b.email,b.city,b.address,b.message,d.price,q.summary AS quote_summary,d.notes,g.guest_count,g.guest_names,g.program_notes,COALESCE(d.final_status,b.status) status,b.created_at FROM bookings b JOIN slots s ON s.id=b.slot_id LEFT JOIN booking_details d ON d.booking_id=b.id LEFT JOIN booking_quotes q ON q.booking_id=b.id LEFT JOIN booking_program g ON g.booking_id=b.id ORDER BY s.start_at').all();return csv(r.results||[],keys,'pakkasukko-bookings.csv');}
 if(path==='/api/admin/export-messages'&&method==='GET'){const keys=['created_at','name','contact','message','status'];const r=await env.DB.prepare('SELECT created_at,name,contact,message,status FROM messages ORDER BY created_at DESC').all();return csv(r.results||[],keys,'pakkasukko-messages.csv');}
 return fail('Маршрут не найден.',404);
}
export default {async fetch(req,env,ctx){
 const url=new URL(req.url);
 try{
  const discovery=searchDiscovery(url,req.method);
  if(discovery)return discovery;
  if(url.pathname.startsWith('/api/')){
    if(!['GET','POST'].includes(req.method)&&!(req.method==='PATCH'&&url.pathname==='/api/admin/bookings/customer-notes'))return fail('Метод не разрешён.',405);
    const origin=req.headers.get('Origin');
    if(['POST','PATCH'].includes(req.method)&&origin!==url.origin&&url.pathname!=='/api/stripe/webhook'&&url.pathname!=='/api/mail/resend-inbound')return fail('Недопустимый источник запроса.',403);
    if(url.pathname==='/api/calendar/live'&&req.method==='GET')return connectCalendar(req,env);
    const response=await api(req,env,ctx,url);
    if(req.method==='POST'&&response.status>=200&&response.status<400&&calendarMutation(url.pathname)){
      await notifyCalendar(env);
    }
    return response;
  }
  const response=await env.ASSETS.fetch(req),h=new Headers(response.headers);
  if(['/admin','/admin.html','/my-orders','/my-orders.html'].includes(url.pathname))h.set('Cache-Control','no-store');
  if(['/admin.js','/my-orders.js'].includes(url.pathname))h.set('Cache-Control','no-cache');
  h.set('X-Content-Type-Options','nosniff');h.set('Referrer-Policy','strict-origin-when-cross-origin');h.set('X-Frame-Options','DENY');
  const searchable=publicSearchPage(url,response);
  if(searchable)h.delete('X-Robots-Tag');else h.set('X-Robots-Tag','noindex,nofollow');
  const page=new Response(response.body,{status:response.status,statusText:response.statusText,headers:h});
  const searchPage=searchable?openPublicPageToSearch(page,req.method):page;
  if(searchable&&req.method==='GET'&&['/','/index.html'].includes(url.pathname)&&searchPage.body){
   try{
    const selected=await selectedPublicCities(env);
    if(selected!==null){
     const visible=displayRouteCities(await fareSettings(env),selected)||[];
     const escape=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c]);
     const tags=visible.map(city=>'<span data-provider-copy data-route-city>'+escape(city.toUpperCase())+'</span>').join('');
     const headers=new Headers(searchPage.headers);headers.delete('ETag');headers.delete('Content-Length');headers.set('Cache-Control','no-store');
     const customized=new Response(searchPage.body,{status:searchPage.status,statusText:searchPage.statusText,headers});
     return new HTMLRewriter().on('#routes .tags',{element(e){e.setInnerContent(tags,{html:true});}}).transform(customized);
    }
   }catch(e){console.error('Pakkasukko city display fallback',e?.message);}
  }
  return searchPage;
 }catch(e){console.error('Pakkasukko server exception',e?.message);return fail('Ошибка обработки запроса.',500);}
}};