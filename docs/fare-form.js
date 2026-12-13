import {discountVisit} from './gift-codes.js';
import {approvedCity,cityKey,mapsLink,validCityQuery,fuelEstimate,distanceDefaults,validPin} from './city-distance.js';
import {defaultFare,prices,quote,describe,euros,visitQuote,performanceRows,performanceChoice,prepaymentForVisit,bookingPaymentMode} from './fares.js?v=75';
import {routeCities} from './route-cities.js';
export function mountFares(form,config){
  const service=form.elements.service,input=form.elements.city;
  const select=document.createElement('select');
  select.setAttribute('aria-label','Город праздника');
  let source;
  function populate(){
    const cities=(config.fares||defaultFare).km;
    if(source===cities)return;
    const previous=select.value;
    select.replaceChildren(...[...(routeCities({km:cities})||['Kitee']),'Другой город'].map(city=>new Option(city,city)));
    if(previous)select.value=Object.hasOwn(cities,previous)?previous:'Другой город';
    if(previous && previous!=='Другой город' && !Object.hasOwn(cities,previous))input.value=previous;
    source=cities;
  }
  input.before(select);input.required=false;
  const distanceRow=document.createElement('div');distanceRow.className='city-distance-row';input.before(distanceRow);distanceRow.append(input);
  const distance=document.createElement('output');distance.className='city-distance-value';distance.setAttribute('aria-live','polite');distanceRow.append(distance);
  const routeBox=document.createElement('div');routeBox.className='city-distance-help';distanceRow.after(routeBox);
  const lookup=document.createElement('button');lookup.type='button';lookup.textContent='Рассчитать расстояние';routeBox.append(lookup);
  const mapButton=document.createElement('button');mapButton.type='button';mapButton.textContent='Выбрать адрес на карте';routeBox.append(mapButton);
  const mapBox=document.createElement('div');mapBox.hidden=true;routeBox.append(mapBox);
  const mapNotice=document.createElement('p');mapNotice.append('Карта загружается по вашему выбору. Для поиска Google получает город и адрес, для маршрута — выбранную точку. ');
  for(const [text,href] of [['Конфиденциальность Google','https://policies.google.com/privacy'],['Условия Google Maps','https://maps.google.com/help/terms_maps.html']]){const a=document.createElement('a');a.textContent=text;a.href=href;a.target='_blank';a.rel='noopener noreferrer';mapNotice.append(a,' ');}routeBox.append(mapNotice);
  const routeLink=document.createElement('a');routeLink.target='_blank';routeLink.rel='noopener noreferrer';routeLink.textContent='Посмотреть маршрут на Google Maps ↗';routeBox.append(routeLink);
  const routeNote=document.createElement('p');routeNote.setAttribute('aria-live','polite');routeBox.append(routeNote);
  const railNote=document.createElement('p');railNote.id='otherCityRailNote';railNote.hidden=true;
  railNote.textContent="В отдалённые города Дед Мороз может приехать поездом, если заранее согласованы встреча на вокзале и переезды между адресами. В этом случае расходы на дорогу рассчитываются по стоимости билетов туда и обратно, а не по километражу. Итоговую цену согласуем с вами до подтверждения заказа.";routeBox.append(railNote);
  let estimate=null,requestId=0,busy=false,lastCity='',pin=null,mapController,routeController,readAddress=()=>form.elements.address.value,writeAddress=v=>{form.elements.address.value=v;};
  const selectedCity=()=>select.value==='Другой город'?input.value.trim():select.value;
  function clearEstimate(){pin=null;estimate=null;requestId++;busy=false;routeController?.abort();}
  function clearMap(){clearEstimate();mapController?.abort();mapBox.hidden=true;mapBox.replaceChildren();mapButton.textContent='Выбрать адрес на карте';}
  async function calculate(){const city=selectedCity(),id=++requestId;routeController?.abort();routeController=new AbortController();busy=true;lookup.disabled=true;routeNote.textContent='Рассчитываем маршрут…';try{const r=await fetch('/api/distance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({city,...(pin?{pin}:{})}),signal:routeController.signal});const data=await r.json();if(id!==requestId)return;estimate=r.ok?data:{kind:r.status===429?'limited':'unknown'};}catch{if(id===requestId)estimate={kind:'unknown'};}finally{if(id===requestId){busy=false;update();}}}
  lookup.onclick=calculate;
  mapButton.onclick=async()=>{if(!mapBox.hidden){clearMap();update();return;}const city=selectedCity(),settings=config.distanceLookup||distanceDefaults;if(!validCityQuery(city)||!settings.enabled||!settings.configured||!settings.browserKey||count!==1)return;mapController=new AbortController();const {signal}=mapController;mapBox.hidden=false;mapButton.textContent='Закрыть карту и удалить точку';try{const {mountDestinationMap}=await import('./destination-map.js');if(signal.aborted)return;await mountDestinationMap(mapBox,{key:settings.browserKey,mapId:settings.mapId,city,address:readAddress(),signal,onClear:()=>{clearEstimate();update();},onPin:p=>{if(signal.aborted||mapBox.hidden||cityKey(selectedCity())!==cityKey(city)||count!==1)return;pin=p;estimate=null;calculate();},onAddress:v=>{if(!signal.aborted&&!mapBox.hidden&&cityKey(selectedCity())===cityKey(city)&&count===1)writeAddress(v);}});}catch{if(!signal.aborted){clearEstimate();mapBox.textContent='Карта недоступна. Введите адрес вручную.';update();}}};
  function updateDistance(other,items){
   const raw=other?input.value.trim():select.value,settings=config.distanceLookup||distanceDefaults,known=approvedCity(config.fares||defaultFare,raw);
   const key=(other?'other:':'listed:')+cityKey(raw),remote=items[service.value]?.remote===true;
   if(lastCity!==key){lastCity=key;clearMap();}
   if(count>1||remote||!settings.enabled||!settings.configured){if(!mapBox.hidden||pin||estimate)clearMap();}
   distanceRow.hidden=!other;routeBox.hidden=remote;distance.hidden=!other;
   railNote.hidden=!other||!!known||remote;
   lookup.hidden=!!known&&!pin||!settings.enabled||!settings.configured;lookup.disabled=busy||!validCityQuery(raw);
   mapButton.hidden=!settings.enabled||!settings.configured||!settings.browserKey||!settings.mapId||count>1;mapButton.disabled=!validCityQuery(raw);
   mapNotice.hidden=mapButton.hidden;
   routeLink.hidden=!validCityQuery(raw)||!!known;routeLink.href=mapsLink(settings.origin,raw);
   if(estimate?.kind==='estimate'){distance.textContent='≈ '+estimate.km+' км';routeNote.textContent='Google Maps · '+estimate.origin+' → '+raw+'. В одну сторону ≈ '+estimate.km+' км; туда и обратно ≈ '+estimate.km*2+' км. Топливо туда и обратно ≈ '+euros(fuelEstimate(estimate.km,config.fares||defaultFare))+'. '+(known?'Действует утверждённый тариф города.':'Итоговую стоимость и возможность выезда подтвердит организатор.');}
   else if(known){const f=config.fares||defaultFare;distance.textContent=f.routes?.[known]?.mode==='rail'?'Поезд':f.km[known]+' км';routeNote.textContent='Расстояние из утверждённого тарифа.';}
   else{distance.textContent='— км';routeNote.textContent=busy?'Рассчитываем маршрут…':!raw?'Введите название города.':estimate?.kind==='limited'?'Лимит расчётов исчерпан. Маршрут согласуем вручную.':settings.enabled&&settings.configured?'Укажите адрес на карте или рассчитайте маршрут от '+settings.origin+'. Итог подтвердит организатор.':'Маршрут от '+settings.origin+' уточнит организатор. Самостоятельно вводить километраж не требуется.';}
   if(estimate?.kind==='limited')routeNote.textContent='Лимит расчётов исчерпан. Маршрут согласуем вручную.'+(known?' Действует утверждённый тариф города.':'');
   if(pin&&estimate?.kind==='unknown')routeNote.textContent='Точка выбрана. Расстояние сейчас недоступно; маршрут согласуем вручную.'+(known?' Действует утверждённый тариф города.':'');
  }
  const block=document.createElement('div');block.className='fare-summary';
  const note=document.createElement('p');
  note.textContent='При бронировании фиксируется максимальная сумма. Если в день выезда будут другие подтверждённые заказы в ваш город на ту же поездку, расходы разделятся и ваша сумма может уменьшиться. Для нескольких адресов в одном городе выберите отдельное время для каждого.';
  const output=document.createElement('strong');output.setAttribute('aria-live','polite');
  const paymentBox=document.createElement('div');paymentBox.className='prepayment-summary';paymentBox.hidden=true;
  const paymentText=document.createElement('p'),paymentLabel=document.createElement('label');
  const paymentConsent=document.createElement('input');paymentConsent.type='checkbox';paymentConsent.name='prepaymentTerms';paymentConsent.value='accepted';
  const terms=document.createElement('span');terms.append('Я ознакомился(-ась) с ');const link=document.createElement('a');link.href='./prepayment.html';link.target='_blank';link.rel='noopener';link.textContent='условиями предоплаты и отмены';terms.append(link,'. Предоплата входит в общую стоимость заказа.');
  paymentLabel.append(paymentConsent,terms);paymentBox.append(paymentText,paymentLabel);
  const giftBox=document.createElement('div');
  const giftLabel=document.createElement('label');
  giftLabel.textContent='Промокод или подарочный сертификат';
  const giftInput=document.createElement('input');
  giftInput.maxLength=64;
  giftInput.spellcheck=false;
  giftLabel.append(giftInput);
  const applyGift=document.createElement('button');
  applyGift.type='button';applyGift.textContent='Применить код';
  const giftStatus=document.createElement('p');giftStatus.setAttribute('role','status');
  giftBox.append(giftLabel,applyGift,giftStatus);
  let gift=null;
  let giftRequest=0;
  function resetGift(){giftRequest++;gift=null;giftStatus.textContent='';}
  giftInput.addEventListener('input',()=>{resetGift();update();});
  giftInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();applyGift.click();}});
  applyGift.onclick=async()=>{
    const id=++giftRequest,code=giftInput.value.trim();
    if(!code){resetGift();update();return;}
    gift=null;update();giftStatus.textContent='Проверяем код…';
    try{
      const response=await fetch('/api/gift-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});
      const rule=await response.json();
      if(id!==giftRequest)return;
      if(!response.ok)throw Error(rule.error);
      gift={...rule,code};update();
    }catch(error){if(id===giftRequest)giftStatus.textContent=error.message||'Проверка временно недоступна.';}
  };
  const priceVisit=(index)=>discountVisit(visitQuote(current,count,index),count===1?gift:null);
  block.append(note,giftBox,output,paymentBox);input.closest('.form-row').after(block);
  // Rates are optional: an unconfigured program keeps the original booking form.
  const choices=document.createElement('div');choices.className='performer-options';choices.hidden=true;
  const durationLabel=document.createElement('label');durationLabel.textContent='Продолжительность выступления';
  const durationSelect=document.createElement('select');durationSelect.setAttribute('aria-label','Продолжительность выступления');
  durationLabel.append(durationSelect);
  const castLabel=document.createElement('label');
  const castTitle=document.createElement('span');castTitle.textContent='Выберите, кто придёт к вам в гости?';
  const castSelect=document.createElement('select');
  castLabel.append(castTitle,castSelect);choices.append(durationLabel,castLabel);
  const hint=document.createElement('p');hint.className='performer-hint';hint.textContent='При изменении длительности свободное время в календаре выше обновится. Выберите подходящий интервал.';choices.append(hint);
  service.closest('label').after(choices);
  let onSelectionChange=()=>{};
  let count=1;
  let selectedSlots=[];
  let current,selectedPerformance=null;
  function updatePerformance(){
    const fare=config.fares||defaultFare;
    const rows=performanceRows(fare,service.value).filter(r=>Number.isInteger(r.solo)||Number.isInteger(r.duo)).sort((a,b)=>a.minutes-b.minutes);
    choices.hidden=!rows.length;
    if(!rows.length){selectedPerformance=null;return;}
    const previous=durationSelect.value;
    durationSelect.replaceChildren(...rows.map(row=>new Option(row.minutes+' мин · от '+euros(Math.min(...[row.solo,row.duo].filter(Number.isInteger))),String(row.minutes))));
    durationSelect.value=rows.some(r=>String(r.minutes)===previous)?previous:String(rows[0].minutes);
    const row=rows.find(r=>String(r.minutes)===durationSelect.value);
    const oldCast=castSelect.value;
    const available=[...(Number.isInteger(row.solo)?[new Option('Дед Мороз · '+euros(row.solo),'solo')]:[]),...(Number.isInteger(row.duo)?[new Option('Дед Мороз и Снегурочка · '+euros(row.duo)+(Number.isInteger(row.solo)&&row.duo>=row.solo?' (+'+euros(row.duo-row.solo)+')':''),'duo')]:[])];
    castSelect.replaceChildren(...available);
    castSelect.value=available.some(o=>o.value===oldCast)?oldCast:(available.some(o=>o.value==='solo')?'solo':'duo');
    selectedPerformance=performanceChoice(fare,service.value,Number(durationSelect.value),castSelect.value);
  }
  function update(){
    populate();
    const other=select.value==='Другой город';
    input.hidden=!other;input.required=other;input.placeholder='Название города';
    const items=config.services||prices(config.site,config.content);
    updateDistance(other,items);
    updatePerformance();
    const times=selectedSlots.map(s=>s.start_at).sort();
    current=quote(config.fares||defaultFare,items[service.value]||{label:'По запросу',remote:false},other?input.value.trim():select.value,count>1,times,selectedPerformance);
    const priced=priceVisit(0);
    giftBox.hidden=Boolean(current.remote);
    giftInput.disabled=Boolean(current.remote);
    giftInput.setCustomValidity(giftInput.value.trim()&&!priced.discount?'Примените подходящий код или очистите поле.':'');
    if(gift)giftStatus.textContent=priced.discount?'Код применён.':count>1?'Код действует на один визит.':'Код не подходит к этому расчёту. Проверьте дату и город или выберите другой код.';
    output.textContent=describe(priced);
    if(!current.remote&&current.travel===null&&estimate?.kind==='estimate'&&count===1){const v=visitQuote(current,1,0);if(Number.isInteger(v.base)){const rough=v.base+fuelEstimate(estimate.km,config.fares||defaultFare);output.textContent+=' · Предварительно '+euros(rough)+' (программа + топливо; итог по согласованию).';}}
    const visitsForPay=Array.from({length:count},(_,i)=>priceVisit(i));
    const payments=visitsForPay.map(v=>prepaymentForVisit(config.fares||defaultFare,v)).filter(Boolean);
    const advance=payments.reduce((sum,p)=>sum+p.amount,0);
    paymentBox.hidden=!advance;paymentConsent.required=Boolean(advance);paymentConsent.disabled=!advance;
    const method=bookingPaymentMode((config.fares||defaultFare).prepayments||defaultFare.prepayments);
    const auto=method==='bank'&&config.fares?.prepayments?.automaticBank===true&&visitsForPay.every(v=>Number.isInteger(v.total));
    const modeText=auto?'Счёт откроется сразу после отправки заявки. Время резервируется до '+(config.fares?.prepayments?.holdHours||24)+' ч., но не позже начала визита.':method==='stripe'?'Оплата через защищённую ссылку Stripe после выставления счёта.':'Оплата банковским переводом после выставления счёта.';
    paymentText.textContent=advance?'Обязательная предоплата: '+euros(advance)+'. '+modeText+' Предоплата входит в общую стоимость.':'';
    const signature=JSON.stringify([method,auto,config.fares?.prepayments?.holdHours||24,payments]);
    if(!advance||(paymentBox.dataset.signature&&paymentBox.dataset.signature!==signature))paymentConsent.checked=false;
    paymentBox.dataset.signature=signature;paymentBox.dataset.method=method;
    if(count>1){
      const visits=Array.from({length:count},(_,i)=>priceVisit(i));
      const total=visits.every(v=>v.total!==null)?visits.reduce((sum,v)=>sum+v.total,0):null;
      output.textContent='Коллективная заявка · Визитов: '+count+(current.durationMinutes?' · '+(current.performerCast==='duo'?'Дед Мороз и Снегурочка':'Дед Мороз')+' · '+current.durationMinutes+' минут':'')+' · Программа за адрес: '+(current.base==null?'по согласованию':euros(current.base))+' · Одна поездка: '+(current.travel==null?'по согласованию':euros(current.travel))+' · Максимум за все адреса: '+(total===null?'по согласованию':euros(total));
      const holidayVisits=visits.filter(v=>v.holidayName);
      if(holidayVisits.length)output.textContent+=' · Праздничный тариф +'+current.holidayPercent+'% на '+holidayVisits.length+' '+(holidayVisits.length===1?'визит':'визита(ов)');
      if(total!==null)output.textContent+=' · По времени: '+visits.map(v=>euros(v.total)).join(' / ');
    }
  }
  for(const control of [select,service,input])control.addEventListener('input',update);
  service.addEventListener('change',()=>{update();onSelectionChange();});
  for(const control of [select,input]){control.addEventListener('input',()=>onSelectionChange());control.addEventListener('change',()=>{update();onSelectionChange();});}
  for(const control of [durationSelect,castSelect])control.addEventListener('change',()=>{update();onSelectionChange();});
  form.addEventListener('reset',()=>{clearMap();resetGift();giftInput.value='';queueMicrotask(update);});
  update();
  return {note,castTitle,update,selectedCity,bindAddress(read,write){readAddress=read;writeAddress=write;},addressChanged(){if(!mapBox.hidden||estimate){clearMap();update();}},onSelectionChange(fn){onSelectionChange=fn;},durationMinutes(){return selectedPerformance?.minutes||0;},setCount(n){count=Math.max(1,n);selectedSlots=[];update();},setSlots(slots){const next=[...(slots||[])].sort((a,b)=>a.start_at.localeCompare(b.start_at));if(selectedSlots.length&&JSON.stringify(selectedSlots.map(s=>s.id))!==JSON.stringify(next.map(s=>s.id)))clearMap();selectedSlots=next;count=Math.max(1,selectedSlots.length);update();},payload(){update();return {city:current.city,...(gift&&priceVisit(0).discount?{giftCode:gift.code,giftDiscount:priceVisit(0).discount}:{}),...(pin&&validPin(pin)&&count===1&&!current.remote?{destinationPin:pin}:{}),group:count>1,quoteToken:JSON.stringify(current),paymentMethod:bookingPaymentMode((config.fares||defaultFare).prepayments||defaultFare.prepayments),paymentQuote:JSON.stringify(Array.from({length:count},(_,i)=>prepaymentForVisit(config.fares||defaultFare,priceVisit(i)))),...(selectedPerformance?{performanceMinutes:selectedPerformance.minutes,performerCast:selectedPerformance.cast}:{})};}};
}
