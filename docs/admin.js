import {appendTestOrderToggle} from './test-order-admin.js?v=2';
import {mountFinanceArchive} from './finance-archive.js?v=1';
import {appendOrderHistoryActions} from './order-history-admin.js?v=1';
import {reconcileCards,localDraft,markControlValues} from './admin-live.js?v=1';
import {appendCashReceipt} from './cash-receipt-admin.js?v=1';
import {appendBookingPrice,appendTripGroup} from './booking-price-admin.js?v=1';
import {checkAdminRelease,adminReleaseUrl} from './admin-update.js?v=2';
import {appendCustomerNotes} from './customer-notes-admin.js?v=5-live-communication';
import {mountAdminNavigation,updateAdminOverview,bookingGroup,applyOrderFilter,orderFilterFromHash,appendSubmittedAt,bookingDisclosure} from './admin-shell.js?v=11-test-order';
import {mountMailbox} from './mailbox-admin.js?v=2';
import {giftKinds} from './gift-codes.js';
import {appendBookingReferral,focusReferralBooking,referralCardId} from './booking-referral.js?v=2';
import {headingControls,introHeading} from './text-presentation.js';
import {initial} from './site.js?v=70';
import {sellerForm,invoiceControls} from './billing-panel.js?v=price-trip-1';
import {prepaymentControls} from './prepayment-panel.js?v=65';
import {applyBrand} from './site.js';
import {musicAdmin} from './music-admin.js';
import {holidayRules,validFare,validHolidayRule,bookingPaymentMode} from './fares.js?v=75';
import {nextAnnualISO,endAnnualISO,isoToAnnual,compareHolidayRules,shiftEndForNewStart} from './holiday-calendar.js?v=59';
import {renderVideoOrders} from './video-admin.js?v=9-compact-test-order';
import {moveControls,slotControls} from './reschedule-panel.js';

const $=id=>document.getElementById(id);
const activeRelease=document.querySelector('meta[name="pakkasukko-release"]')?.content;
const loadedUrl=new URL(location.href);
if(activeRelease&&loadedUrl.searchParams.get('release')===activeRelease){
 loadedUrl.searchParams.delete('release');history.replaceState(null,'',loadedUrl.href);
 updateStatus('Установлена последняя версия сайта.');
}
document.addEventListener('focusin',event=>{
 const target=event.target;
 if(!target.matches('#dashboard input,#dashboard select,#dashboard textarea')||target.dataset.releaseTouched!==undefined)return;
 target.dataset.releaseTouched='';target.dataset.releaseSaved=target.value;target.dataset.releaseChecked=String(target.checked);
});
let state=null,publicServices={},stripeConnection={enabled:false,mode:'off'};
const navigation=mountAdminNavigation(document,window);
let refreshingAdmin=false,refreshEpoch=0,liveRequest=false,liveVersions=null,liveTimer=0,lastOrdersRead=0;
function connection(kind){
 const node=$('adminLiveStatus');
 const labels={checking:'Подключение…',online:'В сети · данные обновляются автоматически',offline:'Нет связи с сайтом · показаны последние данные'};
 if(node.dataset.state===kind&&node.textContent===labels[kind])return;
 node.dataset.state=kind;node.textContent=labels[kind];
}
function scheduleLive(delay=5000){
 clearTimeout(liveTimer);
 if(state&&!document.hidden)liveTimer=setTimeout(refreshLive,delay);
}
const liveTimeout=()=>typeof AbortSignal==='function'&&typeof AbortSignal.timeout==='function'?{signal:AbortSignal.timeout(6000)}:{};
async function refreshLive(){
 if(!state||document.hidden||liveRequest){scheduleLive();return;}
 if(!navigator.onLine){connection('offline');scheduleLive();return;}
 liveRequest=true;
 const epoch=refreshEpoch;
 try{
  const {versions,unreadMessages}=await request('/api/admin/live-stamp','GET',null,liveTimeout());
  if(epoch!==refreshEpoch||!state)return;
  connection('online');
  const previous=liveVersions||{};
  const next={...previous};
  const changed=kind=>previous[kind]!==String(versions[kind]??0);
  if(Number.isSafeInteger(unreadMessages)&&unreadMessages!==state.unreadMessages){state.unreadMessages=unreadMessages;updateAdminOverview(document,state);}
  if(changed('orders')||Date.now()-lastOrdersRead>60000){
   const snapshot=await request('/api/admin/dashboard','GET',null,liveTimeout());
   if(epoch!==refreshEpoch||!state)return;
   state={...state,bookings:snapshot.bookings,slots:snapshot.slots,unreadMessages:snapshot.unreadMessages};
   render({live:true,skipCalendar:localDraft($('slotList'))});
   updateAdminOverview(document,state);
   next.orders=String(versions.orders??0);lastOrdersRead=Date.now();
  }else if(!localDraft($('slotList'))&&$('slotList').dataset.refreshDeferred==='1')render({live:true});
  if(changed('video')&&!localDraft($('videoOrderList'))&&!$('videoOrderList').contains(document.activeElement)){await reloadVideoOrders();next.video=String(versions.video??0);}
  if(changed('finance')&&await reloadInvoices())next.finance=String(versions.finance??0);
  if(changed('mail')&&$('mailReader').hidden){await mailbox.refresh();next.mail=String(versions.mail??0);}
  if(epoch===refreshEpoch)liveVersions=next;
 }catch(error){
  if(epoch!==refreshEpoch)return;
  if(error.status===401){state=null;liveVersions=null;await reload();}
  else connection('offline');
 }finally{liveRequest=false;scheduleLive();}
}
document.addEventListener('visibilitychange',()=>scheduleLive(0));
window.addEventListener('online',()=>{connection('checking');scheduleLive(0);});
window.addEventListener('offline',()=>{connection('offline');scheduleLive();});
window.addEventListener('pageshow',()=>scheduleLive(0));
function updateStatus(message,error=false){const node=$('adminUpdateStatus');node.textContent=message;node.classList.toggle('error',error);}
$('adminRefresh').addEventListener('click',async()=>{
 if(refreshingAdmin)return;
 if(!confirm('Обновить данные с сервера? Несохранённые изменения в формах могут быть потеряны.'))return;
 const control=$('adminRefresh');control.disabled=true;refreshingAdmin=true;updateStatus('Обновляем данные…');
 try{if(await reload())updateStatus('Данные обновлены.');}finally{refreshingAdmin=false;control.disabled=false;}
});
$('adminUpdate').addEventListener('click',async()=>{
 const control=$('adminUpdate');if(control.disabled)return;control.disabled=true;updateStatus('Проверяем новую версию…');
 try{
  const result=await checkAdminRelease({current:document.querySelector('meta[name="pakkasukko-release"]')?.content,fetcher:fetch,parse:html=>new DOMParser().parseFromString(html,'text/html')});
  if(!result.changed){updateStatus('Установлена последняя версия сайта.');return;}
  if([...document.querySelectorAll('#dashboard [data-release-touched]')].some(control=>control.value!==control.dataset.releaseSaved||String(control.checked)!==control.dataset.releaseChecked)&&
   !confirm('Есть несохранённый текст. Обновить версию сайта и потерять черновик?')){
   updateStatus('Новая версия доступна. Сохрани изменения и нажми «Обновить сайт» ещё раз.');return;
  }
  updateStatus('Открываем новую версию…');
  location.replace(adminReleaseUrl(location.href,result.next));
 }catch(e){updateStatus('Не удалось проверить обновления. '+e.message,true);}
 finally{control.disabled=false;}
});
const preview=location.hostname.endsWith('github.io')||location.hostname.endsWith('githack.com');
if(!preview)request('/api/public-config').then(config=>applyBrand(document,config.site?.logo)).catch(()=>{});
if(preview){$('previewNotice').classList.remove('hidden');$('loginForm').querySelector('button').disabled=true;}
async function request(path,method='GET',data,options={}){
 const r=await fetch(path,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,cache:'no-store',...options});
 let body;try{body=await r.json();}catch{const e=Error('Сервер бронирования ещё не подключён.');e.status=r.status;throw e;}
 if(!r.ok){const e=Error(body.error||'Ошибка сервера');e.status=r.status;throw e;}return body;
}
const mailbox=mountMailbox(document,window,request,unread=>{
 if(state){state.unreadMessages=unread;updateAdminOverview(document,state);}
});
function status(id,message,isError=false){$(id).textContent=message;$(id).classList.toggle('error',isError);}
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);if(cls)node.className=cls;return node;}
function textBlock(parent,tag,text,cls){const child=el(tag,text,cls);parent.append(child);return child;}
function button(parent,label,cb,cls){const b=el('button',label,cls);b.type='button';b.addEventListener('click',cb);parent.append(b);return b;}
function format(stamp){return (stamp||'').replace('T',' ');}
async function mountHeadingQuickEditor(){
 const box=$('headingQuickEditor');if(!box||box.dataset.ready)return;
 try{
  const data=await request('/api/admin/editor');const model=Object.assign(initial(),data.model||{});
  model.headingParts??={};model.headingOverrides??={};
  // Preserve any existing draft and require an explicit save or publish.
  const mock=document.createElement('h2');mock.append(document.createTextNode(introHeading[0].text),document.createElement('br'));const em=document.createElement('em');em.textContent=introHeading[1].text;mock.append(em);
  const published=el('p','Заголовок «Подарить воспоминания»','status');box.append(published);
  let dirty=false,revision=data.id||0;
  headingControls(box,model,'intro',mock,()=>{dirty=true;published.textContent='Есть несохранённые изменения';});
  for(const [publish,label] of [[false,'Сохранить черновик'],[true,'Опубликовать']])button(box,label,async()=>{
   try{if(!dirty&&!publish){published.textContent='Нет изменений';return;}
    if(publish&&data.history?.[0]?.published===0&&!confirm('Будет опубликован весь текущий черновик сайта, включая другие сохранённые правки. Продолжить?'))return;
    const result=await request('/api/admin/editor','POST',{id:revision,model,publish});revision=result.id;dirty=false;published.textContent=publish?'Опубликовано':'Черновик сохранён';
   }catch(e){published.textContent=e.message;}
  },'btn btn-dark');
  box.dataset.ready='1';
 }catch(e){box.textContent=e.message;}
}
$('textAppearance')?.addEventListener('toggle',()=>{if($('textAppearance').open)mountHeadingQuickEditor();});
const publicCitiesPanel=$('publicCitiesSettings'),publicCitiesForm=$('publicCitiesForm');
let loadingPublicCities=false,savingPublicCities=false,publicCitiesDirty=false;
async function loadPublicCities(){
 if(loadingPublicCities||savingPublicCities||publicCitiesDirty)return;
 loadingPublicCities=true;
 const fields=$('publicCitiesFields'),choices=$('publicCitiesChoices');fields.disabled=true;
 status('publicCitiesStatus','Загрузка городов…');
 try{
  const {cities,published}=await request('/api/admin/public-cities');
  choices.replaceChildren();
  for(const city of cities){
   const label=document.createElement('label'),input=document.createElement('input');
   label.style.cssText='display:flex;flex-direction:row;align-items:center;gap:8px;margin:6px 0;font-size:14px';
   input.type='checkbox';input.name='publicCity';input.value=city;
   input.style.cssText='width:16px;height:16px;min-height:0;margin:0;padding:0;flex:0 0 16px';
   input.checked=published===null||published.includes(city);
   label.append(input,document.createTextNode(city));choices.append(label);
  }
  status('publicCitiesStatus',published===null?'Пока показываются все города из тарифов.':'Снятые с показа города остаются доступны в заявке.');
  fields.disabled=false;
 }catch(e){status('publicCitiesStatus',e.message,true);}
 finally{loadingPublicCities=false;}
}
publicCitiesPanel.addEventListener('toggle',()=>{if(publicCitiesPanel.open)loadPublicCities();});
publicCitiesForm.addEventListener('change',()=>{publicCitiesDirty=true;status('publicCitiesStatus','Есть несохранённые изменения.');});
publicCitiesForm.addEventListener('submit',async e=>{
 e.preventDefault();const fields=$('publicCitiesFields');if(fields.disabled||savingPublicCities)return;
 const cities=[...fields.querySelectorAll('input:checked')].map(input=>input.value);
 savingPublicCities=true;fields.disabled=true;
 try{
  await request('/api/admin/public-cities','POST',{cities});
  publicCitiesDirty=false;status('publicCitiesStatus','Список сохранён. Показано городов: '+cities.length+'.');
 }catch(e){status('publicCitiesStatus',e.message,true);}
 finally{fields.disabled=false;savingPublicCities=false;}
});
async function loadDistanceSettings(){try{const s=await request('/api/admin/distance-settings');$('distanceOrigin').value=s.origin;$('distanceLimit').value=s.dailyLimit;$('distanceEnabled').checked=s.enabled;$('distanceEnabled').disabled=!s.configured;$('distanceKeyStatus').textContent=s.configured?'Ключи подключены. Проверьте ограничения и квоты Google Cloud.':'Ключи пока не подключены. Сохранённые тарифы работают без карты.';}catch(e){status('distanceStatus',e.message,true);}}
$('distanceSettings')?.addEventListener('toggle',()=>{if($('distanceSettings').open)loadDistanceSettings();});
$('distanceForm').onsubmit=async e=>{e.preventDefault();try{await request('/api/admin/distance-settings','POST',{origin:$('distanceOrigin').value,enabled:$('distanceEnabled').checked,dailyLimit:$('distanceLimit').valueAsNumber});status('distanceStatus','Сохранено.');}catch(e){status('distanceStatus',e.message,true);}};
const sampleKeys=new Map();
$('sampleSend').onclick=async()=>{
 const stage=$('sampleStage').value,theme=$('sampleTheme').value;
 const variant=stage+'/'+theme;
 if(!sampleKeys.has(variant))sampleKeys.set(variant,crypto.randomUUID());
 $('sampleSend').disabled=true;
 $('sampleTheme').disabled=$('sampleStage').disabled=true;
 try{
  await request('/api/admin/request-email-sample','POST',{stage,theme,key:sampleKeys.get(variant)});
  $('sampleStatus').textContent='Почтовый сервис принял письмо для администратора.';
  sampleKeys.delete(variant);
 }catch(e){$('sampleStatus').textContent=e.message;}
 finally{$('sampleSend').disabled=false;$('sampleTheme').disabled=$('sampleStage').disabled=false;}
};
async function reload(){
 const epoch=++refreshEpoch;
 try{state=await request('/api/admin/dashboard');lastOrdersRead=Date.now();try{stripeConnection=await request('/api/admin/stripe/status');}catch{stripeConnection={enabled:false,mode:'off'};}try{publicServices=(await request('/api/public-config')).services||{};}catch{publicServices={};}$('loginBox').classList.add('hidden');$('adminLoginTitle').classList.add('hidden');$('dashboard').classList.remove('hidden');$('logout').classList.remove('hidden');navigation.showCurrent();updateAdminOverview(document,state);mailbox.refresh();render();renderFare();renderPrepayments();renderPerformance();await reloadVideoOrders();await reloadInvoices();await reloadBookingState();if(epoch===refreshEpoch){connection('online');scheduleLive(5000);}return true;}
 catch(e){
  if(e.status===401||!state){
   $('dashboard').classList.add('hidden');$('adminLoginTitle').classList.remove('hidden');$('loginBox').classList.remove('hidden');$('logout').classList.add('hidden');
   if(e.status===401){state=null;liveVersions=null;mailbox.clear();}else status('loginStatus',e.message,true);
  }else updateStatus('Не удалось обновить данные: '+e.message,true);
  return false;
 }
}
async function reloadVideoOrders(){
 await renderVideoOrders($('videoOrderList'),request,orders=>{
  if(!state)return;
  state.videoOrders=orders;
  updateAdminOverview(document,state);
  applyOrderFilter(document,orderFilterFromHash(location.hash));
 });
}
const financeArchive=mountFinanceArchive(document,window,request);
async function reloadInvoices(){return financeArchive.reload();}
function fareNumber(parent,title,value,max,step='0.01'){
 const label=el('label',title),input=el('input');
 Object.assign(input,{type:'number',min:'0',max:String(max),step,value,required:true});
 label.append(input);parent.append(label);return input;
}
function addFareCity(city='',km=0,r={}){
 const row=el('fieldset'),grid=el('div',undefined,'admin-grid');
 const nameLabel=el('label','Город'),name=el('input');
 Object.assign(name,{value:city,required:true,maxLength:80});nameLabel.append(name);grid.append(nameLabel);
 const modeLabel=el('label','Способ поездки'),mode=el('select');
 mode.add(new Option('Автомобиль','car'));mode.add(new Option('Поезд','rail'));
 mode.value=r.mode||'car';modeLabel.append(mode);grid.append(modeLabel);
 const distance=fareNumber(grid,'Километры в одну сторону',km,2000,'0.1');
 const ticket=fareNumber(grid,'Билеты туда и обратно, €',r.ticket||0,5000);
 const nights=fareNumber(grid,'Ночей в гостинице',r.nights||0,30,'1');
 const hotel=fareNumber(grid,'Цена за ночь, €',r.hotel||0,2000);
 const meals=fareNumber(grid,'Питание за поездку, €',r.meals||0,2000);
 const display=()=>{
   distance.parentElement.style.display=mode.value==='car'?'':'none';
   ticket.parentElement.style.display=mode.value==='rail'?'':'none';
 };
 mode.onchange=display;display();row.append(grid);
 button(row,'Убрать город из тарифа',()=>row.remove());
 row.readRoute=()=>({city:name.value.trim(),km:distance.valueAsNumber,route:{mode:mode.value,
   ticket:ticket.valueAsNumber,nights:nights.valueAsNumber,hotel:hotel.valueAsNumber,meals:meals.valueAsNumber}});
 $('fareCities').append(row);return name;
}
function renderFare(){
 const f=state.fares,box=$('fareInputs');box.replaceChildren();$('fareCities').replaceChildren();
 renderHoliday();
 fareNumber(box,'Цена бензина, €/л',f.fuel,20,'0.001').id='fareFuel';
 fareNumber(box,'Расход, л/100 км',f.consumption,100,'0.1').id='fareConsumption';
 for(const [city,km] of Object.entries(f.km))if(city!=='Kitee')addFareCity(city,km,f.routes?.[city]);
}
// City-by-city advance payment: persisted together with fares but edited independently.
function refreshPaymentMode(){
 const select=$('bookingPaymentMethod'),mode=select.value;
 $('paymentTariffFields').hidden=mode==='none';$('autoBankFields').hidden=mode!=='bank';
 $('bookingPaymentHint').textContent=mode==='none'?'Новые заявки без предоплаты. Тарифы городов и старые счета сохраняются.':mode==='bank'?'В автоматическом режиме счёт открывается сразу после заявки. Оплату проверяет администратор.':stripeConnection.enabled&&stripeConnection.mode==='live'?'Онлайн-ссылка Stripe после выставления счёта; оплата подтверждается платёжным сервисом.':'Stripe не подключён в рабочем режиме. Для реальных заявок выберите банковский перевод или без предоплаты.';
}
function renderPrepayments(){
 const p=state.fares.prepayments||{enabled:true,dueDays:14,defaultRule:{mode:'fixed',percent:0,amount:5000},rules:{}};
 const select=$('bookingPaymentMethod');select.value=bookingPaymentMode(p);
 const stripeOption=select.querySelector('[value="stripe"]');stripeOption.disabled=!(stripeConnection.enabled&&stripeConnection.mode==='live')&&select.value!=='stripe';
 refreshPaymentMode();
 $('automaticBank').checked=p.automaticBank===true;$('holdHours').value=p.holdHours||24;
 $('prepaymentDue').value=p.dueDays||14;
 $('prepaymentBase').value=((p.defaultRule?.amount??5000)/100).toFixed(2);
 const list=$('prepaymentCities');list.replaceChildren();
 for(const city of Object.keys(state.fares.km)){
  const row=el('fieldset',undefined,'record'),grid=el('div',undefined,'admin-grid');
  const title=textBlock(row,'h3',city);
  const modeLabel=el('label','Способ предоплаты'),mode=el('select');
  for(const [label,key] of [['Как в общем тарифе','inherit'],['Без предоплаты','none'],['Стоимость дороги','travel'],['Процент от полной суммы','percent'],['Фиксированная сумма','fixed']])mode.add(new Option(label,key));
  const rule=p.rules?.[city]||{mode:'inherit',percent:0,amount:0};mode.value=rule.mode;
  modeLabel.append(mode);grid.append(modeLabel);
  const percent=fareNumber(grid,'Процент от заказа, %',rule.percent||0,100,'1');
  const amount=fareNumber(grid,'Фиксированная предоплата, €',(rule.amount/100||0).toFixed(2),100000);
  const refresh=()=>{percent.parentElement.hidden=mode.value!=='percent';amount.parentElement.hidden=mode.value!=='fixed';};
  mode.addEventListener('change',refresh);refresh();row.append(grid);
  row.readPayment=()=>[city,{mode:mode.value,percent:Math.round(percent.valueAsNumber),amount:Math.round(amount.valueAsNumber*100)}];
  list.append(row);
 }
 status('prepaymentStatus','Текущий режим: '+$('bookingPaymentMethod').selectedOptions[0].textContent+'.');
}
$('prepaymentForm').onsubmit=async event=>{
 event.preventDefault();
 const submit=$('prepaymentForm').querySelector('[type="submit"]'),rules=Object.fromEntries([...$('prepaymentCities').children].map(row=>row.readPayment()));
 const method=$('bookingPaymentMethod').value;
 if(method==='stripe'&&!(stripeConnection.enabled&&stripeConnection.mode==='live')){status('prepaymentStatus','Stripe не подключён в рабочем режиме.',true);return;}
 const prepayments={enabled:method!=='none',paymentMethod:method,automaticBank:$('automaticBank').checked,holdHours:Number($('holdHours').value),dueDays:Number($('prepaymentDue').value),defaultRule:{mode:'fixed',percent:0,amount:Math.round(Number($('prepaymentBase').value)*100)},rules};
 const next={...state.fares,prepayments};
 if(!validFare(next)){status('prepaymentStatus','Проверьте процент (0–100), сумму и срок (1–30 дней).',true);return;}
 submit.disabled=true;
 try{
  status('prepaymentStatus','Сохраняем…');
  await request('/api/admin/travel-fare','POST',next);
  const verified=(await request('/api/public-config')).fares;
  if(JSON.stringify(verified.prepayments)!==JSON.stringify(prepayments))throw Error('Настройки не подтвердились после сохранения.');
  state.fares=verified;status('prepaymentStatus','Условия предоплаты сохранены. Изменения применяются только к новым заявкам.');
 }catch(e){status('prepaymentStatus','Не сохранено: '+e.message,true);}
 finally{submit.disabled=false;}
};
$('bookingPaymentMethod').addEventListener('change',refreshPaymentMode);
$('prepaymentForm').addEventListener('input',()=>status('prepaymentStatus','Есть несохранённые изменения.'));

 // Each duration has two independent prices. Stored values are integer euro cents.
function performanceRow(parent,rate={minutes:30,solo:null,duo:null}){
 const row=el('fieldset',undefined,'record performance-rate'),grid=el('div',undefined,'admin-grid');
 const minutes=fareNumber(grid,'Длительность, минуты',rate.minutes,480,'5');
 minutes.min='10';minutes.step='5';
 const solo=fareNumber(grid,'Дед Мороз, €',rate.solo===null?'':(rate.solo/100).toFixed(2),100000);
 const duo=fareNumber(grid,'Дед Мороз + Снегурочка, €',rate.duo===null?'':(rate.duo/100).toFixed(2),100000);
 solo.required=false;duo.required=false;
 row.append(grid);
 button(row,'Удалить продолжительность',()=>{row.remove();status('performanceStatus','Есть несохранённые изменения.');});
 row.readRate=()=>{
  const convert=input=>{
   if(input.value.trim()==='')return null;
   if(!input.validity.valid||!/^[0-9]+(?:\.[0-9]{1,2})?$/.test(input.value))throw Error('Стоимость должна быть числом с точностью до цента.');
   return Math.round(Number(input.value)*100);
  };
  return {minutes:minutes.valueAsNumber,solo:convert(solo),duo:convert(duo)};
 };
 parent.append(row);
 return row;
}
function renderPerformance(){
 const enabled=state.fares.performance?.enabled===true,rates=state.fares.performance?.rates||{};
 $('performanceEnabled').checked=enabled;
 const root=$('performancePrograms');root.replaceChildren();
 const services=Object.keys(publicServices).length?Object.entries(publicServices).filter(([,item])=>!item.remote):[['gift',{label:'от 50 €'}],['home',{label:'от 100 €'}],['event',{label:'По запросу'}]];
 const labels=new Map(services.map(([id,item])=>[id,item.label||id]));
 for(const id of Object.keys(rates))if(!labels.has(id))labels.set(id,id+' (сохранённая программа)');
 for(const [id,label] of labels){
  const section=el('fieldset',undefined,'record performance-service');section.dataset.service=id;
  const name=el('h3',id==='gift'?'Короткое поздравление':id==='home'?'Домашняя программа':id==='event'?'Мероприятие':id);
  const help=el('p','Исходная цена карточки: '+label,'muted');
  const rows=el('div',undefined,'records');
  const match=String(label).match(/^(?:от\s*)?(\d+(?:[.,]\d{1,2})?)\s*€?$/i);
  const original=match?Math.round(Number(match[1].replace(',','.'))*100):null;
  for(const rate of rates[id]||[{minutes:30,solo:original,duo:null}])performanceRow(rows,rate);
  button(section,'＋ Добавить продолжительность',()=>{
   const current=[...rows.children].map(x=>x.readRate().minutes);
   const n=[10,15,20,30,45,60,90,120].find(n=>!current.includes(n))||Math.max(...current,0)+15;
   if(rows.children.length>=25||n>480){status('performanceStatus','Не более 25 продолжительностей для одной программы.',true);return;}
   performanceRow(rows,{minutes:n,solo:null,duo:null});
   status('performanceStatus','Есть несохранённые изменения.');
  });
  section.prepend(name,help,rows);section.readRates=()=>[...rows.children].map(x=>x.readRate()).filter(x=>x.solo!==null||x.duo!==null);
  root.append(section);
 }
 status('performanceStatus',enabled?'Выбор артистов включён. Изменяйте цены и сохраняйте настройки.':'Пока выключено: прежняя форма бронирования работает как раньше.');
}
$('performanceForm').addEventListener('input',()=>status('performanceStatus','Есть несохранённые изменения. Нажмите «Сохранить программы и цены».'));
$('performanceForm').onsubmit=async event=>{
 event.preventDefault();
 const submit=$('performanceForm').querySelector('button[type="submit"]');
 if(submit.disabled)return;
 try{
  const rates=Object.create(null);
  for(const section of $('performancePrograms').children)rates[section.dataset.service]=section.readRates();
  const performance={enabled:$('performanceEnabled').checked,rates};
  const fares={...state.fares,performance};
  if(!validFare(fares))throw Error('Проверьте длительности (10–480 минут, без повторов) и цены (от 0 до 100 000 €).');
  submit.disabled=true;status('performanceStatus','Сохраняем и проверяем настройки…');
  await request('/api/admin/travel-fare','POST',fares);
  const verified=(await request('/api/public-config')).fares;
  if(JSON.stringify(verified?.performance)!==JSON.stringify(performance))throw Error('Сервер не подтвердил сохранение. Не обновляйте страницу, попробуйте ещё раз.');
  state.fares=verified;status('performanceStatus','Сохранено. Посетители увидят только настроенные сочетания артистов и длительности.');
 }catch(e){status('performanceStatus','Не сохранено: '+e.message,true);}
 finally{submit.disabled=false;}
};

$('addFareCity').onclick=()=>addFareCity().focus();
function appendHolidayRule(rule={}){
 const item=el('div',undefined,'record holiday-rule'),grid=el('div',undefined,'holiday-grid');
 const fields={};
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date());
 const startISO=nextAnnualISO(rule.startDate||'24.12',today);
 const endISO=endAnnualISO(startISO,rule.endDate||'25.12');
 for(const [key,title,type,fallback] of [
  ['name','Название праздника','text','Новый праздник'],
  ['startDate','Дата начала','date','24.12'],
  ['startTime','Начало','time','20:00'],
  ['endDate','Дата окончания','date','25.12'],
  ['endTime','Окончание','time','09:00'],
  ['percent','Надбавка, %','number',50]
 ]){
  const label=el('label',title),input=el('input');
  input.type=type;input.required=true;
  input.value=key==='startDate'?startISO:key==='endDate'?endISO:String(rule[key]??fallback);
  if(key==='name')input.maxLength=80;
  if(key.endsWith('Date'))input.addEventListener('click',()=>{try{input.showPicker?.();}catch{/* Native picker icon remains available. */}});
  if(key==='percent'){input.min='0';input.max='300';input.step='1';}
  label.append(input);grid.append(label);fields[key]=input;
 }
 let previousStartISO=startISO;
 fields.startDate.addEventListener('change',()=>{
  const shifted=shiftEndForNewStart(previousStartISO,fields.endDate.value,fields.startDate.value);
  if(shifted)fields.endDate.value=shifted;
  previousStartISO=fields.startDate.value;
 });
 item.append(grid);
 const toggleLabel=el('label','Праздничная надбавка включена','performance-toggle'),enabled=el('input');enabled.type='checkbox';enabled.checked=rule.enabled!==false;toggleLabel.prepend(enabled);item.append(toggleLabel);
 const preview=el('p',undefined,'muted');
 const sample=()=>{const percent=fields.percent.valueAsNumber;preview.textContent=!enabled.checked?'Отключено · действует обычная цена':Number.isInteger(percent)&&percent>=0?'Пример: программа 100 € → '+(100*(1+percent/100)).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+' €':'Проверьте процент надбавки';};
 fields.percent.oninput=sample;enabled.addEventListener('change',sample);sample();item.append(preview);
 const rowWarning=el('p',undefined,'holiday-row-error');rowWarning.hidden=true;rowWarning.setAttribute('role','alert');item.append(rowWarning);
 item.showIssue=message=>{rowWarning.textContent=message;rowWarning.hidden=!message;item.classList.toggle('holiday-invalid',Boolean(message));};
 item.addEventListener('input',()=>{item.showIssue('');holidayFeedback('Есть несохранённые изменения. Нажмите «Сохранить праздничные интервалы».');});
 const actions=el('div',undefined,'admin-actions');
 button(actions,'Удалить этот интервал',()=>{item.remove();holidayFeedback('Интервал удалён из редактора. Для сохранения нажмите «Сохранить праздничные интервалы».');},'decline');
 item.append(actions);
 item.readHoliday=()=>({
  name:fields.name.value.trim(),startDate:isoToAnnual(fields.startDate.value),
  startTime:fields.startTime.value,endDate:isoToAnnual(fields.endDate.value),
  endTime:fields.endTime.value,percent:fields.percent.valueAsNumber,enabled:enabled.checked
 });
 $('holidayRows').append(item);
 return fields.name;
}
function holidayFeedback(message,isError=false){
 status('holidayStatus',message,isError);
 status('holidayStatusTop',message,isError);
}
function sortHolidayRows(){
 const parent=$('holidayRows'),today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date());
 const mode=$('holidaySort').value,rows=[...parent.children];
 rows.sort((a,b)=>compareHolidayRules(a.readHoliday(),b.readHoliday(),mode,today));
 parent.append(...rows);
}
function renderHoliday(){
 const parent=$('holidayRows');parent.replaceChildren();
 for(const rule of holidayRules(state.fares))appendHolidayRule(rule);
 $('holidaySort').value=state.fares.holidaySort||'date';
 sortHolidayRows();
}
$('holidaySort').onchange=()=>{sortHolidayRows();holidayFeedback('Порядок изменён. Нажмите «Сохранить праздничные интервалы».');};
$('holidaySortApply').onclick=sortHolidayRows;
$('holidayAdd').onclick=()=>{
 if($('holidayRows').children.length>=60){status('holidayStatus','Можно добавить не более 60 интервалов.',true);return;}
 appendHolidayRule().focus({preventScroll:true});
 holidayFeedback('Новый интервал добавлен в редактор. Заполните даты и нажмите «Сохранить праздничные интервалы».');
};
$('holidayForm').onsubmit=async event=>{
 event.preventDefault();
 const submit=$('holidayForm').querySelector('button[type="submit"]');
 if(submit.disabled)return;
 sortHolidayRows();
 const rows=[...$('holidayRows').children],sortedRules=rows.map(row=>row.readHoliday());
 const invalid=[];
 for(let i=0;i<rows.length;i++){
  const ok=validHolidayRule(sortedRules[i]);
  rows[i].showIssue(ok?'':'Проверьте название, дату окончания и длительность (от 15 минут до 72 часов). При переходе через полночь выберите следующий день.');
  if(!ok)invalid.push(i);
 }
 if(invalid.length){
  holidayFeedback('Не сохранено: ошибка в '+invalid.length+' интервале(ах). Исправьте выделенные строки и повторите сохранение.',true);
  rows[invalid[0]].scrollIntoView({behavior:'smooth',block:'center'});
  return;
 }
 const fares={...state.fares,holidayRules:sortedRules,holidaySort:$('holidaySort').value};
 if(!validFare(fares)){
  holidayFeedback('Не сохранено: обнаружена ошибка в параметрах тарифа. Проверьте стоимость поездки и интервалы.',true);
  return;
 }
 submit.disabled=true;
 holidayFeedback('Сохраняем интервалы и проверяем запись в базе…');
 try{
  await request('/api/admin/travel-fare','POST',fares);
  const verified=await request('/api/public-config');
  const stored=verified.fares;
  if(!stored||JSON.stringify(stored.holidayRules)!==JSON.stringify(sortedRules)||stored.holidaySort!==fares.holidaySort)
   throw Error('Сервер не подтвердил сохранение после повторного чтения. Изменения оставлены в редакторе для повторной попытки.');
  state.fares=stored;
  holidayFeedback('Сохранено и проверено: '+sortedRules.length+' интервалов. Изменения останутся после обновления страницы.');
 }catch(e){
  holidayFeedback('Ошибка сохранения: '+e.message+'. Исправьте проблему и повторите попытку, не обновляя страницу.',true);
 }finally{submit.disabled=false;}
};
$('fareForm').onsubmit=async event=>{
 event.preventDefault();
 const km=Object.create(null),routes=Object.create(null),names=new Set(['kitee']);km.Kitee=0;
 for(const row of $('fareCities').children){
   const entry=row.readRoute(),key=entry.city.toLowerCase();
   if(!key||names.has(key)){status('fareStatus','Введите уникальное название для каждого города.',true);return;}
   names.add(key);km[entry.city]=entry.km;routes[entry.city]=entry.route;
 }
 const fares={...state.fares,fuel:$('fareFuel').valueAsNumber,consumption:$('fareConsumption').valueAsNumber,km,routes,prepayments:{...(state.fares.prepayments||{enabled:true,dueDays:14,defaultRule:{mode:'fixed',percent:0,amount:5000}}),rules:Object.fromEntries(Object.entries(state.fares.prepayments?.rules||{}).filter(([city])=>Object.hasOwn(km,city)))}};
 try{await request('/api/admin/travel-fare','POST',fares);state.fares=fares;renderPrepayments();status('fareStatus','Тариф сохранён. Города автоматически обновятся на главной странице и в форме бронирования.');}
 catch(e){status('fareStatus',e.message,true);}
};
let savingBookingEmail=false;
async function reloadBookingState(){
 const panel=$('bookingChecklist');panel.replaceChildren();
 try{
   const response=await request('/api/admin/booking-state');
   status('bookingStateStatus',response.enabled?'Приём заявок ВКЛЮЧЁН.':'Приём заявок выключен. Свободное время видно в календаре.');
   $('mailConfirmed').checked=response.mailReceived;
   if(!savingBookingEmail){$('autoBookingVerification').checked=response.autoEmailVerification===true;$('autoBookingVerification').disabled=false;}
   $('privacyConfirmed').checked=response.privacyConfirmed;
   for(const issue of response.missing)textBlock(panel,'p','Требуется: '+issue,'muted');
   if(!response.missing.length)textBlock(panel,'p','Настройки готовы. Приём заявок можно включать.','status');
   $('enableBookings').disabled=response.enabled||!response.turnstileConfigured||!response.emailConfigured||!response.mailTestSent;
   $('disableBookings').disabled=!response.requested;
   $('emailTestButton').disabled=!response.emailConfigured;
 }catch(e){status('bookingStateStatus',e.message,true);}
}
$('autoBookingVerification').onchange=async event=>{
 const control=event.currentTarget,wanted=control.checked;
 savingBookingEmail=true;control.disabled=true;
 status('autoBookingVerificationStatus','Сохраняем…');
 try{
  const result=await request('/api/admin/booking-email-settings','POST',{autoEmailVerification:wanted});
  control.checked=result.autoEmailVerification;
  status('autoBookingVerificationStatus',result.autoEmailVerification?'Автоматическая отправка включена.':'Автоматическая отправка выключена.');
 }catch(error){
  control.checked=!wanted;
  status('autoBookingVerificationStatus',error.message,true);
 }finally{savingBookingEmail=false;control.disabled=false;}
};
$('emailTestButton').onclick=async()=>{
 status('emailTestStatus','Отправляем проверочное письмо…');
 try{const result=await request('/api/admin/email-test','POST',{});status('emailTestStatus',result.message);await reloadBookingState();}
 catch(e){status('emailTestStatus',e.message,true);}
};
$('enableBookings').onclick=async()=>{
 if(!confirm('Включить реальные заявки посетителей? Подтвердите, что получили тестовое письмо и разместили юридическую информацию.'))return;
 try{
   await request('/api/admin/booking-state','POST',{enabled:true,mailReceived:$('mailConfirmed').checked,privacyConfirmed:$('privacyConfirmed').checked});
   await reloadBookingState();
 }catch(e){status('bookingStateStatus',e.message,true);await reloadBookingState();}
};
$('disableBookings').onclick=async()=>{
 if(!confirm('Выключить отправку новых заявок? Ранее полученные заявки останутся в базе.'))return;
 try{await request('/api/admin/booking-state','POST',{enabled:false});await reloadBookingState();}
 catch(e){status('bookingStateStatus',e.message,true);}
};
$('day').value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date());
$('day').onchange=$('period').onchange=()=>render();
function render({live=false,skipCalendar=false}={}){
 const start=new Date($('day').value+'T00:00:00Z');
 if(!Number.isFinite(+start))return;
 const period=$('period').value;
 if(period==='month')start.setUTCDate(1);
 if(period==='week')start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
 const end=new Date(start);
 if(period==='month')end.setUTCMonth(end.getUTCMonth()+1);else end.setUTCDate(end.getUTCDate()+(period==='week'?7:1));
 const slots=state.slots.filter(s=>s.start_at<end.toISOString().slice(0,16)&&s.end_at>start.toISOString().slice(0,16));
 const slotList=$('slotList'),bookingList=$('bookingList');
 const s=live?document.createDocumentFragment():slotList,b=live?document.createDocumentFragment():bookingList;
 const expandedBookings=new Set([...bookingList.querySelectorAll('.booking-disclosure[open]')].map(card=>card.id));
 if(!live){slotList.replaceChildren();bookingList.replaceChildren();}
 const bookingsById=new Map(state.bookings.map(booking=>[booking.id,booking]));
 if(!slots.length)textBlock(s,'p','Интервалы пока не добавлены.','muted');
 for(const slot of slots){
  const item=el('article',undefined,'record');textBlock(item,'h3',format(slot.start_at)+' — '+format(slot.end_at));
  const awaiting=slot.status==='open'&&state.bookings.some(v=>v.slot_id===slot.id&&['pending','confirmed'].includes(v.status)&&!v.final_status);
  textBlock(item,'span',awaiting?'Зарезервировано · ожидает согласования':({open:'Свободно',blocked:'Заблокировано',reserved:'Занято / резерв'}[slot.status]||slot.status),'pill');
  if(slot.note)textBlock(item,'p',slot.note);
  if(slot.status!=='reserved'&&!awaiting)button(item,'Удалить интервал',async()=>{if(!confirm('Удалить выбранное время?'))return;try{await request('/api/admin/slots/delete','POST',{id:slot.id});await reload();}catch(e){alert(e.message);}});
  if(!awaiting)slotControls(item,slot,request,reload);
  s.append(item);
 }
 for(const v of state.bookings){
  const cardId=referralCardId(v.id);
  const {card,body:item}=bookingDisclosure(document,v,format(v.start_at)+' — '+format(v.end_at),expandedBookings.has(cardId));
  card.id=cardId;card.dataset.snapshot=JSON.stringify(v);
  card.addEventListener('toggle',()=>{if(!card.open&&card.dataset.deferred==='1'&&!localDraft(card))render({live:true,skipCalendar:localDraft($('slotList'))});});
  textBlock(item,'p','Телефон: '+v.phone+' · Email: '+(v.email||'—'));
  textBlock(item,'p','Адрес: '+v.city+', '+v.address);
  if(v.trashed_at){
   appendOrderHistoryActions(item,{id:v.id,trashed:true,base:'/api/admin/bookings/',request,refresh:reload});
   b.append(card);continue;
  }

  const pin=JSON.parse(v.quote_snapshot||'{}').destinationPin;if(pin&&Number.isFinite(pin.lat)&&Number.isFinite(pin.lng)){const a=el('a','Открыть точку на карте ↗');a.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(pin.lat+','+pin.lng);a.target='_blank';a.rel='noopener noreferrer';item.append(a);}
  if(v.receipt_mail){
   const labels={pending:'Ожидает решения владельца',failed:'Ошибка отправки',accepted:'Принято почтовым сервисом',review:'Проверьте отправку в Resend. Срок безопасного повтора истёк.'};
   textBlock(item,'p',(v.receipt_stage==='confirmed'?'Письмо после подтверждения · ':'Письмо для проверки заявки · ')+labels[v.receipt_mail]);
   textBlock(item,'p','Проверочная отправка администратору · '+labels[v.receipt_preview]);
   for(const [recipient,state,label] of [
    ['owner',v.receipt_preview,'Отправить себе для проверки'],
    ['client',v.receipt_mail,'Отправить заказчику']
   ]){
    if(v.status!=='pending'||v.final_status||!['pending','failed'].includes(state))continue;
    const control=button(item,label,async()=>{
     if(recipient==='client'&&!confirm('Отправить письмо заказчику на '+v.email+'?'))return;
     control.disabled=true;
     try{await request('/api/admin/bookings/send-receipt','POST',{id:v.id,stage:v.receipt_stage,recipient});}
     catch(e){alert(e.message);}
     finally{control.disabled=false;await reload();}
    });
   }
  }
  if(v.quote_summary)textBlock(item,'p','Зафиксировано при отправке · '+v.quote_summary);
  const referralBooking=bookingsById.get(v.referral_booking_id);
  appendBookingReferral(item,v,referralBooking?()=>{
   location.hash='#orders/'+bookingGroup(referralBooking);
   navigation.showCurrent();
   return focusReferralBooking(document,referralBooking.id);
  }:null);
  if(v.bonus_code||(v.status==='confirmed'&&(!v.final_status||v.final_status==='completed')&&v.email)){
   const bonusBox=el('details',undefined,'booking-bonus');
   bonusBox.append(el('summary',v.bonus_code?'Подарочный бонус 5 € выдан':'Подарочный бонус 5 €'));
   if(v.bonus_code){
    const expired=typeof v.bonus_expires==='string'&&v.bonus_expires<new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date());
    if(v.bonus_used)textBlock(bonusBox,'p','Код '+v.bonus_code+' уже использован для другой заявки.');
    else if(v.bonus_state==='disabled'||expired||v.final_status==='cancelled')textBlock(bonusBox,'p','Код '+v.bonus_code+(expired||v.final_status==='cancelled'?' больше не действует.':' отключён.'));
    else{
     const expires=v.bonus_expires.split('-').reverse().join('.');
     const share='Спасибо, что пригласили Деда Мороза! Ваш код '+v.bonus_code+' даёт скидку 5 € на один заказ Pakkasukko. Подарите его друзьям: на ваш заказ скидка не распространяется. Введите код при заказе до '+expires+' включительно: '+location.origin+'/#booking';
     const field=el('textarea');field.readOnly=true;field.rows=3;field.value=share;field.setAttribute('aria-label','Текст с кодом для клиента');
     bonusBox.append(field);
     const notice=textBlock(bonusBox,'p','','status');notice.setAttribute('role','status');
     button(bonusBox,'Копировать текст с кодом',async()=>{
      try{await navigator.clipboard.writeText(share);notice.textContent='Скопировано.';}
      catch{field.focus();field.select();notice.textContent='Текст выделен, его можно скопировать.';}
     });
    }
   }else{
    textBlock(bonusBox,'p','При подтверждении новой заявки код для друзей добавляется автоматически. Если в этом заказе кода ещё нет, его можно активировать вручную. Сумма заказа не изменится.');
    const form=el('form');
    const issue=el('button','Активировать подарочный код на 5 €');issue.type='submit';form.append(issue);
    const feedback=textBlock(form,'p','','status');feedback.setAttribute('role','status');
    form.onsubmit=async event=>{
     event.preventDefault();if(!confirm('Активировать одноразовый код на 5 € для друзей клиента? Код появится в кабинете клиента. Письмо не отправится.'))return;issue.disabled=true;
     try{await request('/api/admin/bookings/issue-bonus','POST',{id:v.id,activateForFriend:true});await reload();}
     catch(error){feedback.textContent=error.message;}finally{issue.disabled=false;}
    };
    bonusBox.append(form);
   }
   item.append(bonusBox);
  }
  if(v.message)textBlock(item,'p',v.message);
  appendCustomerNotes(item,v,request);
  appendBookingPrice(item,v,request);
  appendCashReceipt(item,v,request);
  appendTripGroup(item,v,request);
  const preparation=el('details'),heading=el('summary','✎ Редактировать заказ · подготовка праздника');
  preparation.append(heading);
  if(v.guest_count!=null)textBlock(preparation,'p','Гостей: '+v.guest_count);
  const editor=el('form');editor.className='admin-grid';
  const field=(title,tag,value)=>{const label=el('label',title),control=el(tag);control.value=value??'';label.append(control);editor.append(label);return control;};
  const guests=field('Количество гостей (если известно)','input',v.guest_count);guests.type='number';guests.min='1';guests.max='10000';guests.step='1';
  const names=field('Имена гостей / детей','textarea',v.guest_names);names.maxLength=4000;names.rows=4;
  const notes=field('Пожелания и сценарий праздника','textarea',v.program_notes);notes.maxLength=4000;notes.rows=5;
  textBlock(editor,'p','Только для администратора. Указывайте лишь необходимые для поздравления данные. Цена и время не меняются.','muted');
  const save=el('button','Сохранить данные праздника','btn btn-dark');save.type='submit';editor.append(save);
  const feedback=el('p','','status');feedback.setAttribute('role','status');editor.append(feedback);
  editor.addEventListener('submit',async e=>{e.preventDefault();if(!editor.reportValidity())return;save.disabled=true;try{await request('/api/admin/bookings/program','POST',{id:v.id,guestCount:guests.value===''?null:guests.valueAsNumber,guestNames:names.value,programNotes:notes.value});feedback.textContent='Данные сохранены.';await reload();}catch(err){feedback.textContent=err.message;feedback.classList.add('error');}finally{save.disabled=false;}});
  preparation.append(editor);item.append(preparation);
  appendSubmittedAt(item,v.created_at);
  textBlock(item,'small','Заявка: '+v.id);
  appendTestOrderToggle(item,v,'booking',request,reload);
  if(!v.final_status&&v.status==='pending')for(const [label,next,cls] of [...(JSON.parse(v.quote_snapshot||'{}').prepayment?.amount?[]:[['Подтвердить визит','confirmed','confirm']]),...(v.deposit_number?[]:[['Отклонить','declined','decline']])]){
   button(item,label,async()=>{if(!confirm('Обработать заявку: '+label+'?'))return;try{await request('/api/admin/bookings/status','POST',{id:v.id,status:next});await reload();}catch(e){alert(e.message);}},cls);
  }
  if(!v.final_status&&['pending','confirmed'].includes(v.status)){
   for(const [key,title] of [['cancelled','Отменить'],...(v.status==='confirmed'?[['completed','Выполнено']]:[])]){
    button(item,title,async()=>{try{await request('/api/admin/bookings/status','POST',{id:v.id,status:key});await reload();}catch(e){alert(e.message);}});
   }
   const values={};
   for(const [key,title,value] of [['price',v.quote_summary?'Дополнительная договорённость':'Стоимость',v.price],['minutes','Минуты интервала',(+new Date(v.end_at+'Z')-new Date(v.start_at+'Z'))/60000],['notes','Заметки',v.notes]]){
    const label=el('label',title),input=el('input');values[key]=input;input.value=value??'';label.append(input);preparation.append(label);
   }
   button(preparation,'Сохранить детали',async()=>{try{await request('/api/admin/bookings/details','POST',{id:v.id,...Object.fromEntries(Object.entries(values).map(([k,i])=>[k,i.value]))});await reload();}catch(e){alert(e.message);}});
  }
  if(v.final_status||v.status==='declined'){
   appendOrderHistoryActions(item,{id:v.id,trashed:false,canTrash:v.final_status==='cancelled'||v.status==='declined',base:'/api/admin/bookings/',request,refresh:reload});
  }
  moveControls(item,v,state.slots,request,reload);
  prepaymentControls(item,v,request,reload,stripeConnection);
   invoiceControls(item,v,request,reload);
  markControlValues(card);b.append(card);
 }
 if(live){
  if(skipCalendar)slotList.dataset.refreshDeferred='1';
  else {slotList.replaceChildren(s);markControlValues(slotList);delete slotList.dataset.refreshDeferred;}
  reconcileCards(bookingList,b,{preserve:card=>card.open||localDraft(card)});
 }else {markControlValues(slotList);delete slotList.dataset.refreshDeferred;}
 applyOrderFilter(document,orderFilterFromHash(location.hash));
 

}
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();try{await request('/api/admin/login','POST',Object.fromEntries(new FormData(e.currentTarget)));$('loginForm').reset();status('loginStatus','');await reload();}catch(err){status('loginStatus',err.message,true);}});
$('logout').addEventListener('click',async()=>{try{await request('/api/admin/logout','POST');}finally{await reload();}});
const travelCutoffDate=$('travelCutoffDate'),travelCutoffTime=$('travelCutoffTime');
if(travelCutoffDate&&travelCutoffTime){
 travelCutoffDate.value=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date());
 let loadedDate='',loadId=0;
 const readCutoff=async()=>{
  const id=++loadId,date=travelCutoffDate.value;loadedDate='';travelCutoffTime.disabled=true;
  try{const data=await request('/api/admin/slots/travel-cutoffs');if(id!==loadId)return;travelCutoffTime.value=data.cutoffs?.[date]||'';loadedDate=date;status('travelCutoffStatus','');}
  catch(e){if(id===loadId)status('travelCutoffStatus',e.message,true);}
  finally{if(id===loadId)travelCutoffTime.disabled=false;}
 };
 travelCutoffDate.addEventListener('change',readCutoff);
 $('travelCutoffForm').closest('details').addEventListener('toggle',e=>{if(e.currentTarget.open)void readCutoff();});
 $('travelCutoffForm').addEventListener('submit',async e=>{
  e.preventDefault();if(loadedDate!==travelCutoffDate.value){status('travelCutoffStatus','Сначала загрузите настройку выбранной даты.',true);return;}
  const button=e.currentTarget.querySelector('button');button.disabled=true;
  try{await request('/api/admin/slots/travel-cutoffs','POST',{date:loadedDate,returnBy:travelCutoffTime.value||null});status('travelCutoffStatus','Ограничение сохранено.');}
  catch(err){status('travelCutoffStatus',err.message,true);}finally{button.disabled=false;}
 });
}
$('slotForm').addEventListener('submit',async e=>{e.preventDefault();const values=Object.fromEntries(new FormData(e.currentTarget));try{await request('/api/admin/slots','POST',values);status('slotStatus','Интервал добавлен.');await reload();}catch(err){status('slotStatus',err.message,true);}});
if(!preview)reload();

document.getElementById('billingSettings').ontoggle=e=>{if(e.target.open)sellerForm(document.getElementById('sellerForm'),request).catch(err=>alert(err.message));};

document.getElementById('musicSettings').ontoggle=e=>{if(e.target.open)musicAdmin(document.getElementById('musicForm'),request).catch(err=>alert(err.message));};


const gifts=document.querySelector('#giftCodes');
const giftForm=gifts.querySelector('form');
const giftList=gifts.querySelector('ul');
const giftMessage=gifts.querySelector('[role=status]');
for(const [kind,label] of Object.entries(giftKinds))giftForm.elements.kind.add(new Option(label,kind));
async function refreshGifts(){
 try{
  const {codes}=await request('/api/admin/gift-codes');
  giftList.replaceChildren();
  for(const gift of codes){
   const row=document.createElement('li');
   const amount=gift.kind==='percent'?' '+gift.value+'%': ['fixed','certificate'].includes(gift.kind)?' '+(gift.value/100).toFixed(2)+' €':'';
   row.textContent=gift.code+' · '+(gift.bonus_origin?'Подарочный бонус':giftKinds[gift.kind])+amount+' · '+(gift.booking_id?'Использован':({gifted:'Выдан',published:'Опубликован',disabled:'Отключён'}[gift.state]))+(gift.expires?' · до '+gift.expires:'');
   if(!gift.booking_id&&gift.state!=='disabled'){
    const disable=document.createElement('button');disable.type='button';disable.textContent='Отключить';
    disable.onclick=async()=>{try{await request('/api/admin/gift-codes','POST',{action:'disable',code:gift.code});await refreshGifts();}catch(error){giftMessage.textContent=error.message;}};
    row.append(' ',disable);
   }
   giftList.append(row);
  }
 }catch(error){giftMessage.textContent=error.message;}
}
gifts.addEventListener('toggle',()=>{if(gifts.open)refreshGifts();});
giftForm.addEventListener('submit',async event=>{
 event.preventDefault();
 const fields=Object.fromEntries(new FormData(giftForm));
 const value=Number(fields.value);
 fields.value=['fixed','certificate'].includes(fields.kind)?Math.round(value*100):value;
 try{
  const result=await request('/api/admin/gift-codes','POST',fields);
  giftMessage.textContent='Код создан: '+result.code;
  await refreshGifts();
 }catch(error){giftMessage.textContent=error.message;}
});

const interviewPanel=$('interviewSettings');
const interviewForm=$('interviewForm');
const interviewSave=interviewForm.querySelector('button');
const interviewEnabled=interviewForm.elements.enabled;
let interviewReady=false, interviewLoading=false;
interviewPanel.addEventListener('toggle',async()=>{
 if(!interviewPanel.open||interviewReady||interviewLoading)return;
 interviewLoading=true;
 status('interviewStatus','Загружаем настройку…');
 try{
  const result=await request('/api/admin/interview');
  interviewEnabled.checked=result.enabled===true;
  interviewReady=true;
  interviewEnabled.disabled=interviewSave.disabled=false;
  status('interviewStatus','');
 }catch(error){status('interviewStatus',error.message,true);}
 finally{interviewLoading=false;}
});
interviewForm.addEventListener('submit',async event=>{
 event.preventDefault();
 if(!interviewReady||interviewSave.disabled)return;
 interviewEnabled.disabled=interviewSave.disabled=true;
 try{
  const result=await request('/api/admin/interview','POST',{enabled:interviewEnabled.checked});
  interviewEnabled.checked=result.enabled===true;
  status('interviewStatus',result.enabled?'Интервью показано на главной.':'Интервью скрыто с главной.');
 }catch(error){status('interviewStatus',error.message,true);}
 finally{interviewEnabled.disabled=interviewSave.disabled=false;}
});
const workshopPanel=$('giftWorkshopSettings');
const workshopForm=$('giftWorkshopForm');
const workshopSave=workshopForm.querySelector('button');
const workshopStatus=workshopPanel.querySelector('[role=status]');
workshopPanel.addEventListener('toggle',async()=>{
 if(!workshopPanel.open||workshopForm.dataset.ready)return;
 try{
  const workshop=await request('/api/admin/gift-workshop');
  workshopForm.elements.enabled.checked=workshop.enabled;
  for(const field of ['title','description','button'])workshopForm.elements[field].value=workshop[field];
  workshopForm.dataset.ready='true';
  workshopStatus.textContent='';
  workshopSave.disabled=false;
 }catch(error){workshopStatus.textContent=error.message;}
});
workshopForm.addEventListener('submit',async event=>{
 event.preventDefault();
 workshopSave.disabled=true;
 try{
  const values=Object.fromEntries(new FormData(workshopForm));
  values.enabled=workshopForm.elements.enabled.checked;
  await request('/api/admin/gift-workshop','POST',values);
  workshopStatus.textContent='Настройки сохранены.';
 }catch(error){workshopStatus.textContent=error.message;}
 finally{workshopSave.disabled=false;}
});

$('santaLetterForm').addEventListener('submit',async event=>{
 event.preventDefault();
 const form=event.currentTarget,button=event.submitter;
 const fields=Object.fromEntries(new FormData(form));
 if(!confirm('Отправить письмо от Дедушки Мороза на '+fields.email+'?'))return;
 button.disabled=true;
 status('santaLetterStatus','Отправляем письмо…');
 try{
  const result=await request('/api/admin/santa-letter/send','POST',fields);
  form.reset();
  status('santaLetterStatus',result.saved===false?'Письмо отправлено, но копию не удалось сохранить в исходящих. Не отправляйте его повторно.':'Почтовый сервис принял письмо. Копия в исходящих.',result.saved===false);
  mailbox.refresh();
 }catch(error){status('santaLetterStatus',error.message,true);}
 finally{button.disabled=false;}
});
